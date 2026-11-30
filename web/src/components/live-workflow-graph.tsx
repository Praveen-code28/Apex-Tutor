"use client";

import {
  Activity,
  Check,
  Play,
  Radio,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ClientApiError, requestJson } from "@/lib/client-http";
import { formatDateTime } from "@/lib/format";
import {
  fetchWorkflowState,
  fetchWorkflows,
  resumeWorkflow,
} from "@/lib/observability-client";
import type {
  Agent,
  HitLContext,
  WorkflowInterrupt,
  WorkflowListItem,
  WorkflowState,
  WorkflowStartResponse,
} from "@/lib/types";

/**
 * Live Workflow Graph.
 *
 * Subscribes to the server-sent-event feed of one LangGraph thread and renders
 * the pipeline as it moves: the request is registered, the agent decides, a
 * tool call is raised, a human approves (or refuses), the sandbox runs and the
 * treasury is charged.
 *
 * The graph is driven by the same `current_step` values the backend writes, so
 * the panel cannot drift from the real execution.
 */

type NodeState = "pending" | "active" | "attention" | "done" | "failed" | "skipped";

type PipelineNode = {
  key: string;
  label: string;
  detail: string;
};

const PIPELINE: PipelineNode[] = [
  { key: "initialized", label: "Request", detail: "thread registered" },
  { key: "awaiting_tool_execution", label: "Agent", detail: "decision node" },
  { key: "tool_called", label: "Tool call", detail: "e2b_code_executor" },
  { key: "hitl", label: "Approval", detail: "human in the loop" },
  { key: "tool_executed", label: "Sandbox", detail: "microVM executed" },
  { key: "completed", label: "Done", detail: "ledger updated" },
];

/** Where a `current_step` value sits in the pipeline. */
function stepIndex(step: string): number {
  switch (step) {
    case "initialized":
      return 0;
    case "awaiting_tool_execution":
      return 1;
    case "tool_called":
      return 2;
    case "hitl_approved":
    case "hitl_rejected":
    case "hitl_not_required":
    case "hitl_error":
      return 3;
    case "tool_executed":
    case "no_tools_pending":
      return 4;
    case "completed":
      return 5;
    default:
      return 0;
  }
}

const NODE_STYLE: Record<NodeState, string> = {
  pending: "bg-vault/40 text-muted/45",
  active: "bg-signal/[0.07] text-signal",
  attention: "bg-seal/[0.08] text-seal",
  done: "bg-signal/[0.03] text-paper",
  failed: "bg-breach/[0.08] text-breach",
  skipped: "bg-ink/30 text-muted/30",
};

const DOT_STYLE: Record<NodeState, string> = {
  pending: "bg-muted/25",
  active: "bg-signal animate-pulse",
  attention: "bg-seal animate-pulse",
  done: "bg-signal/70",
  failed: "bg-breach",
  skipped: "bg-rule",
};

const NODE_CAPTION: Record<NodeState, string> = {
  pending: "queued",
  active: "executing",
  attention: "holding",
  done: "verified",
  failed: "failed",
  skipped: "skipped",
};

type Transition = {
  id: number;
  step: string;
  status: string;
  at: string;
};

function nowStamp(): string {
  return new Date().toISOString();
}

const CONNECTION_STYLE: Record<
  "idle" | "connecting" | "live" | "closed" | "error",
  string
> = {
  idle: "border-rule bg-ink/40 text-muted/60",
  connecting: "border-seal/40 bg-seal/10 text-seal",
  live: "border-signal/40 bg-signal/10 text-signal",
  closed: "border-rule bg-ink/40 text-muted/60",
  error: "border-breach/40 bg-breach/10 text-breach",
};

export function LiveWorkflowGraph({ agents }: { agents: Agent[] }) {
  const [threads, setThreads] = useState<WorkflowListItem[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [state, setState] = useState<WorkflowState | null>(null);
  const [interrupt, setInterrupt] = useState<WorkflowInterrupt | null>(null);
  const [transitions, setTransitions] = useState<Transition[]>([]);
  const [connection, setConnection] = useState<
    "idle" | "connecting" | "live" | "closed" | "error"
  >("idle");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"start" | "resume" | null>(null);
  const [runAgentId, setRunAgentId] = useState<string>(agents[0]?.id ?? "");

  const sourceRef = useRef<EventSource | null>(null);
  const transitionId = useRef(0);

  const recordTransition = useCallback((step: string, status: string) => {
    transitionId.current += 1;
    const entry: Transition = {
      id: transitionId.current,
      step,
      status,
      at: nowStamp(),
    };
    setTransitions((current) => [entry, ...current].slice(0, 40));
  }, []);

  const refreshThreads = useCallback(async () => {
    try {
      const page = await fetchWorkflows(25);
      setThreads(page.items);
      setError(null);
    } catch (failure) {
      setError(
        failure instanceof ClientApiError
          ? failure.message
          : "The workflow list could not be read.",
      );
    }
  }, []);

  useEffect(() => {
    void refreshThreads();
  }, [refreshThreads]);

  const closeStream = useCallback(() => {
    sourceRef.current?.close();
    sourceRef.current = null;
  }, []);

  /**
   * Open the event stream for one thread.
   *
   * The feed replays the recorded transitions first and then follows the graph
   * live, so a late subscriber still sees the whole journey.
   */
  const openStream = useCallback(
    (threadId: string) => {
      closeStream();
      setConnection("connecting");
      setInterrupt(null);

      const source = new EventSource(`/api/workflows/${threadId}/stream`);
      sourceRef.current = source;

      source.addEventListener("state", (raw) => {
        const message = raw as MessageEvent<string>;
        try {
          const payload = JSON.parse(message.data) as WorkflowState;
          setState(payload);
          recordTransition(payload.current_step, payload.status);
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
        } catch {
          // ignore
        }
      });

      source.addEventListener("done", () => {
        setConnection("closed");
        closeStream();
      });

      source.addEventListener("error", (raw) => {
        const message = raw as MessageEvent<string>;
        try {
          const payload = JSON.parse(message.data) as { error?: string };
          setError(payload.error ?? "the stream reported an error");
        } catch {
          // The transport error is handled by onerror below.
        }
        setConnection("error");
        closeStream();
      });

      source.onerror = () => {
        // The server closes the stream after the terminal event. Any other
        // error is a genuine disconnect.
        if (source.readyState !== EventSource.CLOSED) {
          setConnection("error");
        }
        closeStream();
      };
    },
    [closeStream, recordTransition],
  );

  useEffect(() => closeStream, [closeStream]);

  const selectThread = useCallback(
    async (threadId: string) => {
      setSelected(threadId);
      setTransitions([]);
      setState(null);
      setInterrupt(null);
      try {
        const snapshot = await fetchWorkflowState(threadId);
        setState(snapshot);
      } catch {
        // The stream replays the history anyway.
      }
      openStream(threadId);
    },
    [openStream],
  );

  async function onStart() {
    if (!runAgentId || busy) return;
    setBusy("start");
    setError(null);
    try {
      const started = await requestJson<WorkflowStartResponse>(
        "/api/workflows",
        {
          method: "POST",
          body: JSON.stringify({
            agent_id: runAgentId,
            initial_message: "Execute the demo snippet in the E2B sandbox.",
          }),
        },
      );
      await refreshThreads();
      await selectThread(started.thread_id);
    } catch (failure) {
      setError(
        failure instanceof ClientApiError
          ? failure.message
          : "The workflow could not be started.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function onResume(approved: boolean) {
    if (!selected || busy) return;
    setBusy("resume");
    setError(null);
    try {
      const resumed = await resumeWorkflow(
        selected,
        approved,
        approved ? undefined : "rejected from the dashboard",
      );
      setState(resumed);
      recordTransition(resumed.current_step, resumed.status);
      setInterrupt(null);
      // The graph continued after the decision: follow it again.
      openStream(selected);
    } catch (failure) {
      setError(
        failure instanceof ClientApiError
          ? failure.message
          : "The decision could not be delivered.",
      );
    } finally {
      setBusy(null);
    }
  }

  const nodeStates = useMemo<NodeState[]>(() => {
    const current = state ? stepIndex(state.current_step) : -1;
    const awaiting =
      interrupt !== null ||
      ((state?.hitl_required ?? false) && state?.hitl_approved === null);

    return PIPELINE.map((node, index) => {
      if (node.key === "hitl") {
        if (awaiting) return "attention";
        if (state?.hitl_approved === true) return "done";
        if (state?.hitl_approved === false) return "failed";
        if (current > 3) return "skipped";
        return "pending";
      }
      if (current < 0) return "pending";
      if (index < current) return "done";
      if (index === current) {
        if (state?.status === "failed") return "failed";
        if (state?.status === "completed") return "done";
        return "active";
      }
      return "pending";
    });
  }, [state, interrupt]);

  const connectionTone = CONNECTION_STYLE[connection];

  const currentIndex = state ? stepIndex(state.current_step) : -1;
  const progress =
    currentIndex < 0
      ? 0
      : Math.min(
          100,
          ((currentIndex + (state?.status === "completed" ? 1 : 0.5)) /
            PIPELINE.length) *
            100,
        );
  const awaitingHuman =
    interrupt !== null ||
    ((state?.hitl_required ?? false) && state?.hitl_approved === null);
  const runCaption = !state
    ? "No thread selected"
    : awaitingHuman
      ? "Holding for human authority"
      : state.status === "completed"
        ? "Pipeline complete"
        : state.status === "failed"
          ? "Pipeline failed"
          : `Executing · ${state.current_step.replaceAll("_", " ")}`;

  return (
    <section
      aria-labelledby="workflow-heading"
      className="overflow-hidden border border-rule bg-vault/60"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-5 py-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center border border-signal/25 bg-signal/5 text-signal">
            <Activity aria-hidden className="size-4" strokeWidth={1.5} />
          </span>
          <div>
            <p className="font-mono text-[9px] uppercase tracking-[0.22em] text-muted/50">
              Orchestration / Live feed
            </p>
            <h2
              id="workflow-heading"
              className="mt-1 scroll-mt-24 font-mono text-[11px] uppercase tracking-[0.18em] text-paper"
            >
              Live workflow graph
            </h2>
          </div>
        </div>
        <span
          className={`flex items-center gap-1.5 border px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.16em] ${connectionTone}`}
        >
          <Radio
            aria-hidden
            className={`size-3 ${connection === "live" ? "animate-pulse" : ""}`}
            strokeWidth={1.5}
          />
          {connection}
        </span>
      </header>

      {error ? (
        <p
          role="alert"
          className="border-b border-breach/30 bg-breach/10 px-5 py-2 font-mono text-[10px] text-breach"
        >
          {error}
        </p>
      ) : null}

      <div className="space-y-5 px-5 py-4">
        {/* --- controls ---------------------------------------------------- */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={runAgentId}
            onChange={(event) => setRunAgentId(event.target.value)}
            aria-label="Agent to run"
            disabled={agents.length === 0 || busy !== null}
            className="h-8 border border-rule bg-ink/60 px-2.5 font-mono text-[10px] uppercase tracking-[0.08em] text-paper outline-none transition-colors focus:border-signal/50 disabled:opacity-50"
          >
            {agents.length === 0 ? (
              <option value="">no agents</option>
            ) : (
              agents.map((agent) => (
                <option key={agent.id} value={agent.id} className="bg-vault">
                  {agent.name}
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            onClick={() => void onStart()}
            disabled={busy !== null || !runAgentId}
            className="flex h-8 items-center gap-1.5 border border-signal bg-signal px-3 font-mono text-[9px] uppercase tracking-[0.14em] text-ink transition-colors hover:bg-signal/90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Play aria-hidden className="size-3" strokeWidth={2.5} />
            {busy === "start" ? "Starting…" : "Start workflow"}
          </button>
          <button
            type="button"
            onClick={() => void refreshThreads()}
            className="flex h-8 items-center gap-1.5 border border-rule bg-ink/40 px-2.5 font-mono text-[9px] uppercase tracking-[0.14em] text-muted/70 transition-colors hover:border-signal/30 hover:text-signal"
          >
            <RefreshCw aria-hidden className="size-3" strokeWidth={1.5} />
            Refresh
          </button>
          <span className="ml-auto hidden font-mono text-[9px] uppercase tracking-[0.14em] text-muted/35 sm:inline">
            LangGraph · SSE · durable checkpoints
          </span>
        </div>

        {/* --- thread picker ----------------------------------------------- */}
        {threads.length === 0 ? (
          <p className="border border-dashed border-rule px-4 py-6 text-center font-mono text-[10px] uppercase tracking-[0.16em] text-muted/50">
            No workflow threads yet
          </p>
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {threads.slice(0, 8).map((thread) => {
              const active = thread.thread_id === selected;
              return (
                <li key={thread.thread_id}>
                  <button
                    type="button"
                    onClick={() => void selectThread(thread.thread_id)}
                    aria-pressed={active}
                    title={thread.thread_id}
                    className={`flex items-center gap-1.5 border px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.08em] transition-colors ${
                      active
                        ? "border-signal/40 bg-signal/10 text-signal"
                        : "border-rule bg-ink/40 text-muted/60 hover:border-rule-soft hover:text-paper"
                    }`}
                  >
                    <span
                      aria-hidden
                      className={`size-1.5 rounded-full ${
                        thread.status === "paused"
                          ? "bg-seal"
                          : thread.status === "completed"
                            ? "bg-signal/70"
                            : thread.status === "failed"
                              ? "bg-breach"
                              : "bg-muted/50"
                      }`}
                    />
                    <span className="max-w-[180px] truncate normal-case tracking-normal">
                      {thread.agent_name}
                    </span>
                    <span className="text-muted/35">/</span>
                    <span className="normal-case tracking-normal text-muted/50">
                      {thread.current_step}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {/* --- pipeline ----------------------------------------------------- */}
        {state ? (
          <div className="border border-rule bg-ink/30">
            <div className="relative h-0.5 w-full bg-rule/70">
              <div
                className="absolute inset-y-0 left-0 bg-signal transition-[width] duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule/70 px-3 py-2">
              <p className="flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.16em] text-muted/50">
                <span
                  aria-hidden
                  className={`size-1.5 rounded-full ${
                    awaitingHuman
                      ? "animate-pulse bg-seal"
                      : state.status === "completed"
                        ? "bg-signal"
                        : "animate-pulse bg-signal"
                  }`}
                />
                {runCaption}
              </p>
              <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted/35 tnum">
                {Math.round(progress)}% · {state.current_step}
              </p>
            </div>
            <ol className="grid grid-cols-2 gap-px bg-rule/50 sm:grid-cols-3 lg:grid-cols-6">
              {PIPELINE.map((node, index) => {
                const nodeState = nodeStates[index];
                return (
                  <li
                    key={node.key}
                    aria-current={nodeState === "active" ? "step" : undefined}
                    className={`relative min-h-[96px] px-3 py-3 ${NODE_STYLE[nodeState]}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[9px] tracking-[0.14em] text-muted/35 tnum">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className="relative flex size-1.5 shrink-0">
                        {(nodeState === "active" ||
                          nodeState === "attention") ? (
                          <span
                            aria-hidden
                            className={`absolute inline-flex size-full animate-ping rounded-full ${
                              nodeState === "attention"
                                ? "bg-seal/60"
                                : "bg-signal/60"
                            }`}
                          />
                        ) : null}
                        <span
                          className={`relative inline-flex size-1.5 rounded-full ${DOT_STYLE[nodeState]}`}
                        />
                      </span>
                    </div>
                    <p className="mt-2.5 font-mono text-[10px] uppercase tracking-[0.14em]">
                      {node.label}
                    </p>
                    <p className="mt-1 font-mono text-[9px] leading-relaxed opacity-60">
                      {node.detail}
                    </p>
                    <p className="mt-2 font-mono text-[8px] uppercase tracking-[0.18em] opacity-50">
                      {NODE_CAPTION[nodeState]}
                    </p>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : (
          <p className="border border-dashed border-rule px-4 py-10 text-center font-mono text-[10px] uppercase tracking-[0.16em] text-muted/50">
            Select a thread to follow its transitions
          </p>
        )}

        {/* --- human decision ---------------------------------------------- */}
        {awaitingHuman ? (
          <div className="relative overflow-hidden border border-seal/40 bg-seal/[0.05]">
            <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-seal" />
            <div
              aria-hidden
              className="ledger-hatch pointer-events-none absolute inset-0 opacity-40"
            />
            <div className="relative px-4 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-seal">
                  <TriangleAlert
                    aria-hidden
                    className="size-3.5"
                    strokeWidth={1.5}
                  />
                  Seal · approval required
                </p>
                <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-seal/60">
                  Tool cannot run before a human decides
                </span>
              </div>

              {interrupt?.context ?? state?.hitl_context ? (
                <ApprovalContext
                  context={
                    (interrupt?.context ?? state?.hitl_context) as HitLContext
                  }
                />
              ) : null}

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void onResume(true)}
                  disabled={busy !== null}
                  className="flex items-center gap-2 border border-signal bg-signal px-5 py-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-ink transition-colors hover:bg-signal/90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Check aria-hidden className="size-3.5" strokeWidth={2.5} />
                  {busy === "resume" ? "Sending…" : "Approve"}
                </button>
                <button
                  type="button"
                  onClick={() => void onResume(false)}
                  disabled={busy !== null}
                  className="flex items-center gap-2 border border-breach/50 bg-breach/5 px-5 py-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-breach transition-colors hover:bg-breach/15 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <X aria-hidden className="size-3.5" strokeWidth={2.5} />
                  Reject
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* --- transition log ------------------------------------------------ */}
        {transitions.length > 0 ? (
          <div className="border border-rule bg-ink/30">
            <div className="flex items-center justify-between gap-2 border-b border-rule/70 px-3 py-2">
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted/50">
                Transition log
              </p>
              <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted/35 tnum">
                {transitions.length} frames
              </p>
            </div>
            <ul className="max-h-52 overflow-y-auto px-3 py-1">
              {transitions.map((transition) => (
                <li
                  key={transition.id}
                  className="flex items-baseline gap-2 border-b border-rule/40 py-1.5 font-mono text-[10px] last:border-0"
                >
                  <span className="shrink-0 text-muted/35 tnum">
                    {formatDateTime(transition.at)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-signal/80">
                    {transition.step}
                  </span>
                  <span className="shrink-0 text-muted/50">
                    {transition.status}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function ApprovalContext({ context }: { context: HitLContext }) {
  return (
    <div className="mt-3 border border-seal/20 bg-ink/50 p-3">
      <p className="font-mono text-[11px] text-paper">{context.action}</p>
      <p className="mt-1.5 max-h-28 overflow-y-auto text-[11px] leading-relaxed text-muted">
        {context.description}
      </p>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <span className="border border-seal/30 bg-seal/5 px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.16em] text-seal">
          risk {context.risk_level}
        </span>
        <span className="border border-rule bg-vault px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.16em] text-muted/60">
          suggested {context.suggested_action}
        </span>
      </div>
    </div>
  );
}
