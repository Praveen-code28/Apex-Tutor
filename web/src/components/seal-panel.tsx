"use client";

import { useMemo, useState } from "react";

import { formatMoney } from "@/lib/format";
import type { AuditLogEntry, HitLContext, Wallet } from "@/lib/types";

export type SealPhase =
  | "idle"
  | "armed"
  | "sealed"
  | "settled"
  | "rejected"
  | "failed";

export type Settlement = {
  beforeMinor: number | null;
  afterMinor: number;
  currency: string;
};

type Props = {
  phase: SealPhase;
  agentName: string;
  ownerFirstName: string;
  wallet: Wallet | null;
  context: HitLContext | null;
  costMinor: number | null;
  code: string | null;
  pending: boolean;
  settlement: Settlement | null;
  entry: AuditLogEntry | null;
  error: string | null;
  onApprove: () => void;
  onReject: () => void;
};

function Disc({ phase }: { phase: SealPhase }) {
  const landed = phase === "sealed" || phase === "settled";
  const stamped = landed;
  const rejected = phase === "rejected";
  const idle = phase === "idle" || phase === "armed";

  return (
    <div
      aria-hidden
      className={`seal-disc grid size-28 place-items-center rounded-full border-2 ${
        idle || rejected ? "border-slate" : "border-seal"
      } ${stamped ? "bg-seal/10" : "bg-chalk/60"}`}
      data-landed={landed ? "true" : undefined}
    >
      <div
        className={`grid size-[92px] place-items-center rounded-full border ${
          idle || rejected ? "border-slate/60" : "border-seal/60"
        }`}
      >
        {phase === "idle" ? (
          <span className="text-center font-serif text-[13px] leading-tight text-slate">
            AegisPass
            <span className="mt-1 block text-[10px] tracking-[0.18em]">
              SEAL
            </span>
          </span>
        ) : null}
        {phase === "armed" ? (
          <span className="text-center font-serif text-[12px] leading-tight text-seal">
            Human
            <span className="mt-1 block text-[10px] tracking-[0.18em]">
              APPROVAL
            </span>
          </span>
        ) : null}
        {phase === "sealed" ? (
          <span className="text-center font-serif text-[15px] font-medium leading-tight text-seal">
            SEALED
            <span className="mt-1 block text-[9px] tracking-[0.18em]">
              AEGISPASS
            </span>
          </span>
        ) : null}
        {phase === "settled" ? (
          <span className="text-center font-serif text-[15px] font-medium leading-tight text-seal">
            SETTLED
            <span className="mt-1 block text-[9px] tracking-[0.18em]">
              AEGISPASS
            </span>
          </span>
        ) : null}
        {phase === "failed" ? (
          <span className="text-center font-serif text-[12px] leading-tight text-seal">
            Not
            <span className="mt-1 block text-[10px] tracking-[0.18em]">
              SETTLED
            </span>
          </span>
        ) : null}
        {phase === "rejected" ? (
          <span className="text-center font-serif text-[12px] leading-tight text-seal">
            Rejected
            <span className="mt-1 block text-[10px] tracking-[0.18em]">
              NO DEBIT
            </span>
          </span>
        ) : null}
      </div>
    </div>
  );
}

function Fact({
  term,
  value,
}: {
  term: string;
  value: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="type-small text-slate">{term}</dt>
      <dd className="nums mt-0.5 break-words type-ui text-ink">{value}</dd>
    </div>
  );
}

export function SealPanel({
  phase,
  agentName,
  ownerFirstName,
  wallet,
  context,
  costMinor,
  code,
  pending,
  settlement,
  entry,
  error,
  onApprove,
  onReject,
}: Props) {
  const [showFullCode, setShowFullCode] = useState(false);

  const debitLabel =
    costMinor !== null && costMinor > 0
      ? formatMoney(costMinor, wallet?.currency ?? "USD")
      : null;

  const balanceLabel = wallet
    ? formatMoney(wallet.balance_minor, wallet.currency)
    : "Not read";

  const consequence = useMemo(() => {
    if (debitLabel) {
      return `${agentName} asks to run code in the E2B sandbox. This will debit ${debitLabel} from its wallet before the sandbox starts.`;
    }
    return `${agentName} asks to run code in the E2B sandbox. This will debit its treasury wallet before the sandbox starts.`;
  }, [agentName, debitLabel]);

  const preview = useMemo(() => {
    if (!code) return null;
    const lines = code.split("\n");
    return lines.slice(0, 6).join("\n");
  }, [code]);

  const canDecide = phase === "armed" || phase === "failed";
  const settledBefore =
    settlement && settlement.beforeMinor !== null
      ? formatMoney(settlement.beforeMinor, settlement.currency)
      : null;
  const settledAfter = settlement
    ? formatMoney(settlement.afterMinor, settlement.currency)
    : null;
  const settledDebit =
    settlement && settlement.beforeMinor !== null
      ? settlement.beforeMinor - settlement.afterMinor
      : null;
  const settledCurrency = settlement?.currency ?? wallet?.currency ?? "USD";

  const renderFacts = (tool: string, debit: string) => (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-rule py-3 sm:grid-cols-4">
      <Fact term="Agent" value={agentName} />
      <Fact term="Tool" value={tool} />
      <Fact term="Debit" value={debit} />
      <Fact term="Balance now" value={balanceLabel} />
    </dl>
  );

  return (
    <section
      data-testid="seal-panel"
      aria-labelledby="seal-heading"
      className="seal-surface min-h-[240px] border-2 border-seal p-5 sm:min-h-[260px] sm:p-6"
    >
      <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_120px] sm:items-start">
        <div className="min-w-0">
          <p className="type-small text-slate">Human approval</p>

          <h3 id="seal-heading" className="type-section mt-1 text-ink">
            {phase === "idle"
              ? "No approval is waiting."
              : phase === "armed"
                ? "Approval required."
                : phase === "sealed"
                  ? "Sealed."
                  : phase === "settled"
                    ? "Settled."
                    : phase === "rejected"
                      ? "Rejected."
                      : "Not settled."}
          </h3>

          <p className="type-ui mt-2 max-w-[52ch] text-ink" aria-live="polite">
            {phase === "idle"
              ? "Starting a workflow sends its request here. The sandbox does not start until the debit is approved and written."
              : phase === "armed"
                ? consequence
                : phase === "sealed"
                  ? "Waiting for the treasury and sandbox."
                  : phase === "settled"
                    ? settledBefore && settledAfter
                      ? `Debit recorded. ${settledBefore} became ${settledAfter}.`
                      : settledAfter
                        ? `Debit recorded. The balance is now ${settledAfter}.`
                        : "Debit recorded."
                    : phase === "rejected"
                      ? "No debit was requested."
                      : "The treasury or sandbox returned an error."}
          </p>
        </div>

        <div className="justify-self-end self-start">
          <Disc phase={phase} />
        </div>
      </div>

      {phase === "idle" ? (
        <div className="mt-4">
          {renderFacts("e2b_code_executor", "\u2014")}
          <p className="mt-3 type-small text-slate">
            The debit appears here before you decide.
          </p>
        </div>
      ) : null}

      {phase === "armed" || phase === "failed" ? (
        <div className="mt-4 space-y-3">
          {renderFacts(
            context?.action ?? "e2b_code_executor",
            debitLabel ?? "Set by the treasury",
          )}

          {preview ? (
            <div>
              <div className="flex items-center justify-between gap-3">
                <span className="type-small text-slate">Code preview</span>
                <button
                  type="button"
                  onClick={() => setShowFullCode((value) => !value)}
                  aria-expanded={showFullCode}
                  className="tap type-small text-press underline-offset-4 hover:underline"
                >
                  {showFullCode ? "Show less" : "Show full code"}
                </button>
              </div>
              <pre
                className={`code-preview mt-1.5 border border-rule bg-chalk p-2.5 text-left type-small leading-relaxed text-ink ${
                  showFullCode ? "max-h-56 overflow-auto" : "max-h-24 overflow-hidden"
                }`}
              >
                <code>{code}</code>
              </pre>
            </div>
          ) : null}

          <p className="type-small text-slate">
            Signed in with a passkey as {ownerFirstName}.
          </p>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="seal-approve"
              onClick={onApprove}
              disabled={!canDecide || pending}
              className="btn btn-primary"
            >
              Approve debit
            </button>
            <button
              type="button"
              data-testid="seal-reject"
              onClick={onReject}
              disabled={!canDecide || pending}
              className="btn btn-quiet"
            >
              Reject request
            </button>
          </div>
        </div>
      ) : null}

      {phase === "sealed" ? (
        <div className="mt-4 border-t border-rule pt-3">
          <p className="flex items-center gap-2 type-small text-slate">
            <span aria-hidden className="size-1.5 border border-seal bg-seal" />
            Status: <span className="text-ink">Sealed.</span>
          </p>
        </div>
      ) : null}

      {phase === "settled" ? (
        <div className="mt-4 border-t border-rule pt-3 space-y-2">
          {settledDebit !== null ? (
            <p
              key={`debit-${settledDebit}`}
              className="balance-swap nums type-ui text-ink"
            >
              {"\u2212"}
              {formatMoney(settledDebit, settledCurrency)}
            </p>
          ) : settledAfter ? (
            <p key={settledAfter} className="balance-swap nums type-ui text-ink">
              {settledAfter}
            </p>
          ) : null}
          {settledAfter ? (
            <p className="nums type-small text-slate">
              Debited. Balance {settledAfter}.
            </p>
          ) : null}
          <p className="flex items-center gap-2 type-small text-slate">
            <span aria-hidden className="size-1.5 border border-seal bg-seal" />
            Status: <span className="text-ink">Settled.</span>
          </p>
          {entry ? (
            <div className="space-y-1">
              <p className="type-small text-ink">
                Entry #{entry.sequence} is in the chain.
              </p>
              <p className="nums break-all type-small text-slate">
                {entry.entry_hash}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      {phase === "rejected" ? (
        <div className="mt-4 space-y-3">
          {renderFacts("e2b_code_executor", "Declined")}
          <p className="flex items-center gap-2 type-small text-slate border-t border-rule pt-3">
            <span aria-hidden className="size-1.5 border border-slate" />
            Status: <span className="text-ink">Rejected.</span>
          </p>
        </div>
      ) : null}

      {phase === "failed" ? (
        <p
          role="alert"
          className="mt-3 border border-seal bg-chalk px-3 py-2 type-small text-seal"
        >
          Not settled. The treasury or sandbox returned an error.{" "}
          {error ? `${error} ` : ""}
          Check the audit ledger, then try the decision again or start a new
          workflow.
        </p>
      ) : null}
    </section>
  );
}
