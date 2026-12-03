"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ClientApiError, requestJson } from "@/lib/client-http";
import { formatDateTime } from "@/lib/format";
import {
  creditWallet,
  fetchAuditLogs,
  fetchWallet,
  fetchWorkflowState,
  fetchWorkflows,
  resumeWorkflow,
} from "@/lib/observability-client";
import type {
  Agent,
  AuditLogEntry,
  HitLContext,
  Wallet,
  WorkflowInterrupt,
  WorkflowListItem,
  WorkflowState,
  WorkflowStartResponse,
} from "@/lib/types";

import { LedgerPanel } from "./ledger-panel";
import { SandboxOutput } from "./sandbox-output";
import { SealPanel, type SealPhase, type Settlement } from "./seal-panel";
import { WalletPanel } from "./wallet-panel";
import { WorkflowStage } from "./workflow-stage";

type Connection = "idle" | "connecting" | "live" | "closed" | "error";

type Transition = {
  id: number;
  step: string;
  status: string;
  at: string;
};

type Busy = "start" | "approve" | "reject" | "topup" | null;

const START_MESSAGE = "Execute the demo snippet in the E2B sandbox.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function describeFailure(failure: unknown, nextStep: string): string {
  const detail =
    failure instanceof ClientApiError
      ? failure.message.trim()
      : failure instanceof Error
        ? failure.message.trim()
        : "";
  if (!detail) return nextStep;
  return `${capitalise(detail).replace(/\.$/, "")}. ${nextStep}`;
}

function stageIndex(state: WorkflowState | null, phase: SealPhase): number {
  if (phase === "armed" || phase === "rejected") return 2;
  if (phase === "sealed" || phase === "settled") return 3;
  if (!state) return -1;
  if (state.status === "completed") return 3;

  switch (state.current_step) {
    case "initialized":
      return 0;
    case "awaiting_tool_execution":
      return 1;
    case "tool_called":
    case "hitl_required":
    case "hitl_approved":
    case "hitl_rejected":
      return 2;
    case "hitl_not_required":
    case "tool_executed":
    case "no_tools_pending":
      return 3;
    default:
      return state.status === "failed" ? 3 : 1;
  }
}

function settlementFromState(state: WorkflowState | null): Settlement | null {
  if (!state) return null;
  for (const item of state.tool_results) {
    const result = item.result;
    if (!isRecord(result)) continue;
    if (typeof result.balance_after_minor !== "number") continue;
    const afterMinor = result.balance_after_minor;
    const deducted =
      typeof result.deducted_minor === "number" ? result.deducted_minor : null;
    return {
      beforeMinor: deducted !== null ? afterMinor + deducted : null,
      afterMinor,
      currency: typeof result.currency === "string" ? result.currency : "USD",
    };
  }
  return null;
}

function readCost(
  interrupt: WorkflowInterrupt | null,
  state: WorkflowState | null,
): number | null {
  if (interrupt && typeof interrupt.cost_minor === "number") {
    return interrupt.cost_minor;
  }
  if (isRecord(state?.pending_interrupt)) {
    const value = state.pending_interrupt.cost_minor;
    if (typeof value === "number") return value;
  }
  return null;
}

function readCode(
  context: HitLContext | null,
  state: WorkflowState | null,
): string | null {
  const fromContext = context?.parameters?.code;
  if (typeof fromContext === "string" && fromContext) return fromContext;

  if (state) {
    for (const message of state.messages) {
      const calls = message.tool_calls;
      if (!Array.isArray(calls)) continue;
      for (const call of calls) {
        if (!isRecord(call) || !isRecord(call.args)) continue;
        const code = call.args.code;
        if (typeof code === "string" && code) return code;
      }
    }
  }

  const metadataCode = state?.metadata?.code;
  if (typeof metadataCode === "string" && metadataCode) return metadataCode;
  return null;
}

function newestSequence(entries: AuditLogEntry[]): number {
  return entries.reduce((max, entry) => Math.max(max, entry.sequence), 0);
}

function pendingInterrupt(
  state: WorkflowState,
): WorkflowInterrupt | null {
  const pending = state.pending_interrupt;
  return isRecord(pending) ? (pending as WorkflowInterrupt) : null;
}

export function DemoConsole({
  agents,
  ownerFirstName,
}: {
  agents: Agent[];
  ownerFirstName: string;
}) {
  const [agentId, setAgentId] = useState(agents[0]?.id ?? "");
  const [wallets, setWallets] = useState<Record<string, Wallet>>({});
  const [walletError, setWalletError] = useState<string | null>(null);
  const [walletPending, setWalletPending] = useState(false);
  const [walletRevision, setWalletRevision] = useState(0);

  const [ledger, setLedger] = useState<AuditLogEntry[]>([]);
  const [ledgerTotal, setLedgerTotal] = useState(0);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [ledgerLive, setLedgerLive] = useState(true);
  const [ledgerRevision, setLedgerRevision] = useState(0);

  const [threads, setThreads] = useState<WorkflowListItem[]>([]);
  const [threadsError, setThreadsError] = useState<string | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);

  const [state, setState] = useState<WorkflowState | null>(null);
  const stateRef = useRef<WorkflowState | null>(null);
  const [interrupt, setInterrupt] = useState<WorkflowInterrupt | null>(null);
  const [phase, setPhase] = useState<SealPhase>("idle");
  const phaseRef = useRef<SealPhase>("idle");
  const decisionRef = useRef<boolean | null>(null);
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const settlementRef = useRef<Settlement | null>(null);
  const [settlementEntry, setSettlementEntry] = useState<AuditLogEntry | null>(
    null,
  );
  const [transitions, setTransitions] = useState<Transition[]>([]);
  const [connection, setConnection] = useState<Connection>("idle");
  const [busy, setBusy] = useState<Busy>(null);
  const [workflowError, setWorkflowError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState("No workflow has started.");

  const sourceRef = useRef<EventSource | null>(null);
  const transitionId = useRef(0);
  const decided = useRef(false);
  const doneBumped = useRef(false);
  const baselineSequence = useRef(0);
  const resumeStartedAt = useRef(0);
  const balanceAtDecision = useRef<number | null>(null);
  const settleTimer = useRef<number | null>(null);
  const mounted = useRef(true);

  const selectPhase = useCallback((next: SealPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const applyState = useCallback((next: WorkflowState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const rememberSettlement = useCallback(
    (next: Settlement, selectedAgent: string) => {
      settlementRef.current = next;
      setSettlement(next);
      setWallets((current) => {
        const wallet = current[selectedAgent];
        if (!wallet) return current;
        return {
          ...current,
          [selectedAgent]: { ...wallet, balance_minor: next.afterMinor },
        };
      });
    },
    [],
  );

  const recordTransition = useCallback((step: string, status: string) => {
    transitionId.current += 1;
    const id = transitionId.current;
    setTransitions((current) =>
      [{ id, step, status, at: new Date().toISOString() }, ...current].slice(
        0,
        40,
      ),
    );
  }, []);

  /* --- wallets ---------------------------------------------------------- */

  useEffect(() => {
    let alive = true;

    async function load() {
      if (agents.length === 0) {
        if (alive) setWallets({});
        return;
      }
      const next: Record<string, Wallet> = {};
      let failures = 0;
      await Promise.all(
        agents.map(async (agent) => {
          try {
            next[agent.id] = await fetchWallet(agent.id);
          } catch {
            failures += 1;
          }
        }),
      );
      if (!alive) return;
      setWallets((current) => ({ ...current, ...next }));
      setWalletError(
        failures === agents.length
          ? "The treasury wallets could not be read. Check the API status, then use Refresh."
          : null,
      );
    }

    void load();
    return () => {
      alive = false;
    };
  }, [agents, walletRevision]);

  /* --- audit ledger ----------------------------------------------------- */

  const loadLedger = useCallback(async () => {
    try {
      const page = await fetchAuditLogs(25);
      if (!mounted.current) return;
      setLedger(page.items);
      setLedgerTotal(page.page.total);
      setLedgerError(null);
    } catch (failure) {
      if (!mounted.current) return;
      setLedgerError(
        describeFailure(
          failure,
          "The audit ledger could not be read. Check the API status, then use Refresh.",
        ),
      );
    } finally {
      if (mounted.current) setLedgerLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger, ledgerRevision]);

  useEffect(() => {
    if (!ledgerLive) return;
    const timer = setInterval(() => void loadLedger(), 10000);
    return () => clearInterval(timer);
  }, [ledgerLive, loadLedger]);

  /* --- threads ---------------------------------------------------------- */

  const loadThreads = useCallback(async () => {
    try {
      const page = await fetchWorkflows(25);
      if (!mounted.current) return;
      setThreads(page.items);
      setThreadsError(null);
    } catch (failure) {
      if (!mounted.current) return;
      setThreadsError(
        describeFailure(
          failure,
          "The thread list could not be read. Check the API status, then refresh.",
        ),
      );
    }
  }, []);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  /* --- settlement entry detection -------------------------------------- */

  useEffect(() => {
    if (phase !== "settled" || settlementEntry) return;
    if (decisionRef.current !== true || resumeStartedAt.current === 0) return;

    const candidate = ledger.find(
      (entry) =>
        entry.event_type === "treasury.deduction" &&
        entry.sequence > baselineSequence.current &&
        new Date(entry.created_at).getTime() >= resumeStartedAt.current - 5000,
    );
    if (candidate) setSettlementEntry(candidate);
  }, [ledger, phase, settlementEntry]);

  /* --- stream ----------------------------------------------------------- */

  const closeStream = useCallback(() => {
    sourceRef.current?.close();
    sourceRef.current = null;
  }, []);

  const settleFromServer = useCallback(
    async (id: string, selectedAgent: string) => {
      try {
        const final = await fetchWorkflowState(id);
        if (!mounted.current) return;
        applyState(final);
        const derived = settlementFromState(final);
        if (derived) {
          rememberSettlement(
            {
              ...derived,
              beforeMinor: derived.beforeMinor ?? balanceAtDecision.current,
            },
            selectedAgent,
          );
          selectPhase("settled");
          setStatusText("Settled. The debit is in the ledger.");
          return;
        }
        if (final.status === "failed") {
          selectPhase("failed");
          setWorkflowError(
            final.error ??
              "The treasury or sandbox returned an error. Check the ledger, then try again.",
          );
          setStatusText("The workflow could not settle.");
        }
      } catch {
        // The ledger and wallet refreshes are the fallback evidence.
      }
    },
    [applyState, rememberSettlement, selectPhase],
  );

  const openStream = useCallback(
    (id: string) => {
      closeStream();
      setConnection("connecting");
      doneBumped.current = false;

      const source = new EventSource(`/api/workflows/${id}/stream`);
      sourceRef.current = source;

      source.addEventListener("state", (raw) => {
        const message = raw as MessageEvent<string>;
        try {
          const payload = JSON.parse(message.data) as WorkflowState;
          setConnection("live");
          applyState(payload);
          recordTransition(payload.current_step, payload.status);

          if (payload.status === "failed") {
            setWorkflowError(
              payload.error ??
                "The workflow reported an error. Check the sandbox output and the ledger.",
            );
            if (!settlementRef.current) {
              selectPhase("failed");
              setStatusText("The workflow could not settle.");
            }
            return;
          }

          if (payload.hitl_approved === false) {
            decided.current = true;
            decisionRef.current = false;
            selectPhase("rejected");
            setStatusText("Rejected. No debit was requested.");
            return;
          }

          if (
            payload.hitl_required &&
            payload.hitl_approved === null &&
            !decided.current
          ) {
            selectPhase("armed");
            setStatusText("Approval required.");
            return;
          }

          if (payload.status === "completed" && !settlementRef.current) {
            if (decisionRef.current === true) {
              void settleFromServer(id, agentId);
            } else {
              setStatusText("Workflow complete.");
            }
          }
        } catch {
          // A malformed frame is ignored; the next one carries the truth.
        }
      });

      source.addEventListener("interrupt", (raw) => {
        const message = raw as MessageEvent<string>;
        try {
          const payload = JSON.parse(message.data) as WorkflowInterrupt;
          setInterrupt(payload);
          setConnection("live");
          if (!decided.current) {
            selectPhase("armed");
            setStatusText("Approval required.");
          }
        } catch {
          // ignore
        }
      });

      source.addEventListener("done", () => {
        setConnection("closed");
        closeStream();

        if (!doneBumped.current) {
          doneBumped.current = true;
          if (decisionRef.current === false) {
            setLedgerRevision((value) => value + 1);
          } else {
            setWalletRevision((value) => value + 1);
            setLedgerRevision((value) => value + 1);
          }
        }

        if (decisionRef.current === true && !settlementRef.current) {
          void settleFromServer(id, agentId);
        }
      });

      source.addEventListener("error", (raw) => {
        const message = raw as MessageEvent<string>;
        try {
          const payload = JSON.parse(message.data) as { error?: string };
          setWorkflowError(
            payload.error ??
              "The live feed stopped. Check the API status, then start the workflow again.",
          );
        } catch {
          // The transport error is handled below.
        }
        setConnection("error");
        closeStream();
      });

      source.onerror = () => {
        if (source.readyState !== EventSource.CLOSED) {
          setConnection("error");
          setWorkflowError(
            "The live feed stopped. The ledger may still record the debit; refresh the ledger or start the workflow again.",
          );
        }
        closeStream();
      };
    },
    [
      agentId,
      applyState,
      closeStream,
      recordTransition,
      selectPhase,
      settleFromServer,
    ],
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      sourceRef.current?.close();
      if (settleTimer.current !== null) {
        window.clearTimeout(settleTimer.current);
      }
    };
  }, []);

  /* --- thread selection ------------------------------------------------- */

  const hydrateFromSnapshot = useCallback(
    (snapshot: WorkflowState) => {
      const pending = pendingInterrupt(snapshot);
      if (pending) setInterrupt(pending);

      if (snapshot.hitl_approved === false) {
        decided.current = true;
        decisionRef.current = false;
        selectPhase("rejected");
        setStatusText("Rejected. No debit was requested.");
        return;
      }

      if (snapshot.hitl_required && snapshot.hitl_approved === null) {
        selectPhase("armed");
        setStatusText("Approval required.");
        return;
      }

      if (snapshot.hitl_approved === true) {
        decided.current = true;
        decisionRef.current = true;
        const derived = settlementFromState(snapshot);
        if (derived) {
          rememberSettlement(derived, agentId);
          selectPhase("settled");
          setStatusText("Settled. The debit is in the ledger.");
          return;
        }
        if (snapshot.status === "failed") {
          selectPhase("failed");
          setWorkflowError(
            snapshot.error ??
              "The treasury or sandbox returned an error. Check the ledger, then try again.",
          );
          setStatusText("The workflow could not settle.");
          return;
        }
        selectPhase(snapshot.status === "running" ? "sealed" : "idle");
        setStatusText(
          snapshot.status === "running"
            ? "Sealed. Waiting for the treasury and sandbox."
            : "Thread complete.",
        );
        return;
      }

      if (snapshot.status === "failed") {
        selectPhase("failed");
        setWorkflowError(
          snapshot.error ??
            "The workflow reported an error. Check the sandbox output and the ledger.",
        );
        setStatusText("The workflow failed.");
        return;
      }

      selectPhase("idle");
      setStatusText(
        snapshot.status === "completed"
          ? "Thread complete."
          : "Thread selected. Start the workflow or wait for its next step.",
      );
    },
    [agentId, rememberSettlement, selectPhase],
  );

  const selectThread = useCallback(
    async (id: string) => {
      closeStream();
      setThreadId(id);
      setState(null);
      stateRef.current = null;
      selectPhase("idle");
      setTransitions([]);
      setInterrupt(null);
      setWorkflowError(null);
      setSettlement(null);
      settlementRef.current = null;
      setSettlementEntry(null);
      decisionRef.current = null;
      decided.current = false;
      baselineSequence.current = 0;
      resumeStartedAt.current = 0;
      balanceAtDecision.current = null;
      setConnection("connecting");
      setStatusText("Reading the thread.");

      try {
        const snapshot = await fetchWorkflowState(id);
        if (!mounted.current) return;
        applyState(snapshot);
        hydrateFromSnapshot(snapshot);
      } catch {
        // The stream replays the history anyway.
      }

      openStream(id);
    },
    [applyState, closeStream, hydrateFromSnapshot, openStream, selectPhase],
  );

  /* --- start ------------------------------------------------------------ */

  const resetRun = useCallback(() => {
    closeStream();
    if (settleTimer.current !== null) {
      window.clearTimeout(settleTimer.current);
      settleTimer.current = null;
    }
    setState(null);
    stateRef.current = null;
    setInterrupt(null);
    setTransitions([]);
    decisionRef.current = null;
    decided.current = false;
    doneBumped.current = false;
    baselineSequence.current = 0;
    resumeStartedAt.current = 0;
    balanceAtDecision.current = null;
    settlementRef.current = null;
    setSettlement(null);
    setSettlementEntry(null);
    setWorkflowError(null);
    setConnection("idle");
    setThreadId(null);
    selectPhase("idle");
  }, [closeStream, selectPhase]);

  async function onStart() {
    if (!agentId || busy) return;
    resetRun();
    setBusy("start");
    setStatusText("Starting the workflow.");
    try {
      const started = await requestJson<WorkflowStartResponse>(
        "/api/workflows",
        {
          method: "POST",
          body: JSON.stringify({
            agent_id: agentId,
            initial_message: START_MESSAGE,
          }),
        },
      );
      await loadThreads();
      setStatusText("Request sent. Waiting for the decision.");
      await selectThread(started.thread_id);
    } catch (failure) {
      if (!mounted.current) return;
      selectPhase("failed");
      setWorkflowError(
        describeFailure(
          failure,
          "The workflow could not be started. Check the API status, then try again.",
        ),
      );
      setStatusText("The workflow could not be started.");
    } finally {
      if (mounted.current) setBusy(null);
    }
  }

  /* --- resume ----------------------------------------------------------- */

  const scheduleLedgerCheck = useCallback(
    (baseline: number) => {
      if (settleTimer.current !== null) {
        window.clearTimeout(settleTimer.current);
      }
      settleTimer.current = window.setTimeout(async () => {
        try {
          const first = await fetchAuditLogs(25);
          if (!mounted.current) return;
          setLedger(first.items);
          setLedgerTotal(first.page.total);
          setLedgerError(null);

          const newest = first.items.find(
            (entry) => entry.event_type === "treasury.deduction",
          );
          if (!newest || newest.sequence <= baseline) {
            const second = await fetchAuditLogs(25);
            if (!mounted.current) return;
            setLedger(second.items);
            setLedgerTotal(second.page.total);
          }
        } catch {
          // The regular ledger revision path retries.
        }
      }, 800);
    },
    [],
  );

  async function onDecide(approved: boolean) {
    if (!threadId || busy) return;
    if (phaseRef.current !== "armed" && phaseRef.current !== "failed") return;

    closeStream();
    decided.current = true;
    decisionRef.current = approved;
    setBusy(approved ? "approve" : "reject");
    setWorkflowError(null);
    setInterrupt(null);

    if (approved) {
      baselineSequence.current = newestSequence(ledger);
      resumeStartedAt.current = Date.now();
      balanceAtDecision.current =
        wallets[agentId]?.balance_minor ?? null;
      selectPhase("sealed");
      setStatusText("Sealed. Waiting for the treasury and sandbox.");
    } else {
      selectPhase("rejected");
      setStatusText("Rejected. No debit was requested.");
    }

    try {
      const resumed = await resumeWorkflow(
        threadId,
        approved,
        approved ? undefined : "rejected from the approval desk",
      );
      if (!mounted.current) return;

      applyState(resumed);
      recordTransition(resumed.current_step, resumed.status);
      setInterrupt(null);

      if (!approved) {
        selectPhase("rejected");
        setStatusText("Rejected. No debit was requested.");
        setLedgerRevision((value) => value + 1);
        return;
      }

      setWalletRevision((value) => value + 1);
      setLedgerRevision((value) => value + 1);

      const derived = settlementFromState(resumed);
      if (derived) {
        rememberSettlement(
          {
            ...derived,
            beforeMinor: derived.beforeMinor ?? balanceAtDecision.current,
          },
          agentId,
        );
        selectPhase("settled");
        setStatusText(
          resumed.status === "failed"
            ? "Settled. The workflow then failed; review the sandbox output."
            : "Settled. The debit is in the ledger.",
        );
        if (resumed.status === "failed" && resumed.error) {
          setWorkflowError(resumed.error);
        }
      } else if (resumed.status === "failed" || resumed.error) {
        selectPhase("failed");
        setWorkflowError(
          resumed.error ??
            "The treasury or sandbox returned an error. Check the ledger, then try again.",
        );
        setStatusText("The workflow could not settle.");
      } else {
        selectPhase("sealed");
        setStatusText("Sealed. Waiting for the treasury and sandbox.");
      }

      openStream(threadId);
      scheduleLedgerCheck(baselineSequence.current);
    } catch (failure) {
      if (!mounted.current) return;
      decided.current = false;
      selectPhase("failed");
      setWorkflowError(
        describeFailure(
          failure,
          "The decision was not delivered. Check the workflow state, then try again.",
        ),
      );
      setStatusText("The decision was not delivered.");
      setWalletRevision((value) => value + 1);
      setLedgerRevision((value) => value + 1);
    } finally {
      if (mounted.current) setBusy(null);
    }
  }

  /* --- wallet ----------------------------------------------------------- */

  async function onTopUp(amountMinor: number) {
    if (!agentId || busy) return;
    setBusy("topup");
    setWalletPending(true);
    setWalletError(null);
    try {
      const wallet = await creditWallet(agentId, amountMinor, "dashboard_top_up");
      if (!mounted.current) return;
      setWallets((current) => ({ ...current, [agentId]: wallet }));
      setLedgerRevision((value) => value + 1);
      setStatusText("Top-up recorded in the treasury.");
    } catch (failure) {
      if (!mounted.current) return;
      setWalletError(
        describeFailure(
          failure,
          "The top-up was rejected. Check the amount and try again.",
        ),
      );
    } finally {
      if (mounted.current) {
        setBusy(null);
        setWalletPending(false);
      }
    }
  }

  function onRefreshWallet() {
    setWalletError(null);
    setWalletRevision((value) => value + 1);
  }

  function onAgentChange(next: string) {
    closeStream();
    if (settleTimer.current !== null) {
      window.clearTimeout(settleTimer.current);
      settleTimer.current = null;
    }
    setAgentId(next);
    setThreadId(null);
    setState(null);
    stateRef.current = null;
    setInterrupt(null);
    setTransitions([]);
    setConnection("idle");
    setSettlement(null);
    settlementRef.current = null;
    setSettlementEntry(null);
    decisionRef.current = null;
    decided.current = false;
    setWorkflowError(null);
    setStatusText("No workflow has started.");
    selectPhase("idle");
  }

  /* --- derived ---------------------------------------------------------- */

  const agent = useMemo(
    () => agents.find((item) => item.id === agentId) ?? null,
    [agents, agentId],
  );
  const wallet = agentId ? (wallets[agentId] ?? null) : null;

  const totals = useMemo(() => {
    const byCurrency = new Map<string, number>();
    for (const item of agents) {
      const itemWallet = wallets[item.id];
      const currency = itemWallet?.currency ?? item.currency;
      const balance = itemWallet?.balance_minor ?? item.budget_balance_minor;
      byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + balance);
    }
    return Array.from(byCurrency.entries())
      .map(([currency, minor]) => ({ currency, minor }))
      .sort((a, b) => a.currency.localeCompare(b.currency));
  }, [agents, wallets]);

  const costMinor = readCost(interrupt, state);
  const context = interrupt?.context ?? state?.hitl_context ?? null;
  const code = readCode(context, state);
  const stage = stageIndex(state, phase);
  const decisionPending =
    phase === "armed" || busy === "approve" || busy === "reject";

  const statusSummary = useMemo(() => {
    if (connection === "error") {
      return "Live feed stopped. The ledger may still record the debit.";
    }
    return statusText;
  }, [connection, statusText]);

  return (
    <section aria-label="Approval demo" className="pt-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-0 flex-wrap items-end gap-3">
          <div>
            <label htmlFor="demo-agent" className="type-small text-slate">
              Agent
            </label>
            <select
              id="demo-agent"
              data-testid="agent-select"
              value={agentId}
              onChange={(event) => onAgentChange(event.target.value)}
              disabled={agents.length === 0}
              className="field mt-1 min-w-[168px] max-w-[240px]"
            >
              {agents.length === 0 ? (
                <option value="">No agents yet</option>
              ) : (
                agents.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))
              )}
            </select>
          </div>
          <button
            type="button"
            data-testid="workflow-start"
            onClick={() => void onStart()}
            disabled={!agentId || busy === "start" || decisionPending}
            title={
              decisionPending
                ? "Decide the pending request before starting another workflow."
                : undefined
            }
            className="btn btn-primary disabled:cursor-not-allowed"
          >
            {busy === "start" ? "Starting" : "Start workflow"}
          </button>
        </div>
      </div>

      <p
        data-testid="workflow-status"
        role="status"
        aria-live="polite"
        className="mt-2 max-w-[62ch] type-small text-slate"
      >
        {statusSummary}
      </p>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-6">
        <div className="flex min-w-0 flex-col gap-4">
          <WorkflowStage
            current={stage}
            note={state ? `Step: ${state.current_step}.` : undefined}
          />
          <SealPanel
            phase={phase}
            agentName={agent?.name ?? "This agent"}
            ownerFirstName={ownerFirstName}
            wallet={wallet}
            context={context}
            costMinor={costMinor}
            code={code}
            pending={busy === "approve" || busy === "reject"}
            settlement={settlement}
            entry={settlementEntry}
            error={workflowError}
            onApprove={() => void onDecide(true)}
            onReject={() => void onDecide(false)}
          />
          <SandboxOutput state={state} phase={phase} threadId={threadId} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <WalletPanel
            agent={agent}
            wallet={wallet}
            totals={totals}
            pending={walletPending || busy === "topup"}
            error={walletError}
            onTopUp={(minor) => void onTopUp(minor)}
            onRefresh={onRefreshWallet}
          />
        </div>
      </div>

      <div className="mt-4">
        <LedgerPanel
          entries={ledger}
          total={ledgerTotal}
          loading={ledgerLoading}
          error={ledgerError}
          live={ledgerLive}
          onToggleLive={() => setLedgerLive((value) => !value)}
          onRefresh={() => void loadLedger()}
        />
      </div>

      <div className="mt-4 border-t border-rule pt-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="type-small text-slate">Threads</span>
          {threads.length === 0 ? (
            <span className="type-small text-slate">No threads yet.</span>
          ) : (
            threads.slice(0, 8).map((thread) => {
              const active = thread.thread_id === threadId;
              return (
                <button
                  key={thread.thread_id}
                  type="button"
                  onClick={() => void selectThread(thread.thread_id)}
                  aria-pressed={active}
                  title={thread.thread_id}
                  className={`thread-btn tap ${active ? "" : "hover:border-slate hover:text-ink"}`}
                >
                  <span className="truncate">{thread.agent_name}</span>
                  <span className="shrink-0 text-slate">
                    {", "}
                    {thread.current_step}
                  </span>
                </button>
              );
            })
          )}
          <button
            type="button"
            onClick={() => void loadThreads()}
            className="tap type-small text-press underline-offset-4 hover:underline"
          >
            Refresh threads
          </button>
        </div>

        {threadsError ? (
          <p role="alert" className="mt-2 type-small text-seal">
            {threadsError}
          </p>
        ) : null}

        {transitions.length > 0 ? (
          <details className="mt-3">
            <summary className="tap cursor-pointer type-small text-slate">
              Recent transitions ({transitions.length})
            </summary>
            <ul className="mt-2 max-h-48 overflow-y-auto border-t border-rule">
              {transitions.map((transition) => (
                <li
                  key={transition.id}
                  className="flex flex-wrap items-baseline gap-x-3 border-b border-rule py-1.5 type-small last:border-b-0"
                >
                  <span className="nums text-slate">
                    {formatDateTime(transition.at)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-ink">
                    {transition.step}
                  </span>
                  <span className="text-slate">{transition.status}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </section>
  );
}
