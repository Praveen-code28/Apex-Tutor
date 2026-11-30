"use client";

import { Link2, Pause, Play, RefreshCw, ScrollText } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { ClientApiError } from "@/lib/client-http";
import { formatDateTime, formatMoney } from "@/lib/format";
import { fetchAuditLogs } from "@/lib/observability-client";
import type { AuditLogEntry, AuditOutcome } from "@/lib/types";

/**
 * Audit Ledger Log.
 *
 * A read-only window over the append-only ledger. Every row carries the
 * SHA-256 hash that chains it to its predecessor, so a gap or a rewrite in
 * the sequence is visible at a glance.
 */

const OUTCOME_STYLE: Record<AuditOutcome, string> = {
  allow: "border-signal/30 bg-signal/5 text-signal",
  deny: "border-breach/30 bg-breach/5 text-breach",
  error: "border-seal/30 bg-seal/5 text-seal",
};

/** Ledger rows that move money, in the order the taxonomy defines them. */
const MOVEMENT_EVENTS = new Set([
  "treasury.deduction",
  "treasury.refund",
  "treasury.insufficient_funds",
]);

function eventTone(eventType: string): string {
  if (eventType.startsWith("treasury.")) return "text-signal";
  if (eventType.startsWith("passport.")) return "text-proof";
  if (eventType.startsWith("tool.")) return "text-paper";
  if (eventType.startsWith("policy.")) return "text-seal";
  return "text-muted";
}

function BalanceDelta({ entry }: { entry: AuditLogEntry }) {
  if (
    entry.balance_before_minor === null &&
    entry.balance_after_minor === null
  ) {
    return <span className="font-mono text-[10px] text-muted/30">—</span>;
  }
  const before = entry.balance_before_minor ?? 0;
  const after = entry.balance_after_minor ?? 0;
  const currency = entry.currency ?? "USD";
  return (
    <span className="whitespace-nowrap font-mono text-[10px] text-muted tnum">
      {formatMoney(before, currency)}
      <span className="mx-1 text-muted/30">→</span>
      <span className={after >= before ? "text-signal" : "text-breach"}>
        {formatMoney(after, currency)}
      </span>
    </span>
  );
}

function HashCell({ entry }: { entry: AuditLogEntry }) {
  const prev = entry.prev_hash ? `${entry.prev_hash.slice(0, 8)}…` : "genesis";
  return (
    <span
      className="flex items-center gap-1 whitespace-nowrap font-mono text-[10px] text-proof/60 tnum"
      title={`${entry.prev_hash ?? "genesis"} → ${entry.entry_hash}`}
    >
      {prev}
      <Link2 aria-hidden className="size-2.5 text-proof/35" strokeWidth={1.5} />
      <span className="text-proof">{entry.entry_hash.slice(0, 8)}…</span>
    </span>
  );
}

export function AuditLedgerLog({
  limit = 25,
  refreshMs = 10000,
}: {
  limit?: number;
  refreshMs?: number;
}) {
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const page = await fetchAuditLogs(limit);
      setEntries(page.items);
      setTotal(page.page.total);
      setError(null);
    } catch (failure) {
      setError(
        failure instanceof ClientApiError
          ? failure.message
          : "The ledger could not be read.",
      );
    } finally {
      setLoading(false);
    }
  }, [limit]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!live || !refreshMs) return;
    const timer = setInterval(() => {
      void refresh();
    }, refreshMs);
    return () => clearInterval(timer);
  }, [live, refresh, refreshMs]);

  return (
    <section
      aria-labelledby="ledger-heading"
      className="overflow-hidden border border-rule bg-vault/60"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-5 py-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center border border-proof/25 bg-proof/5 text-proof">
            <ScrollText aria-hidden className="size-4" strokeWidth={1.5} />
          </span>
          <div>
            <p className="font-mono text-[9px] uppercase tracking-[0.22em] text-muted/50">
              Integrity / Append-only
            </p>
            <h2
              id="ledger-heading"
              className="mt-1 scroll-mt-24 font-mono text-[11px] uppercase tracking-[0.18em] text-paper"
            >
              Audit ledger
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="mr-1 hidden font-mono text-[9px] uppercase tracking-[0.14em] text-muted/40 sm:inline tnum">
            {total} entries · sha-256
          </span>
          <button
            type="button"
            onClick={() => setLive((value) => !value)}
            aria-pressed={live}
            className={`flex h-8 items-center gap-1.5 border px-2.5 font-mono text-[9px] uppercase tracking-[0.14em] transition-colors ${
              live
                ? "border-signal/30 bg-signal/10 text-signal"
                : "border-rule bg-ink/40 text-muted/70 hover:text-paper"
            }`}
          >
            {live ? (
              <Pause aria-hidden className="size-3" strokeWidth={1.5} />
            ) : (
              <Play aria-hidden className="size-3" strokeWidth={1.5} />
            )}
            {live ? "Live" : "Paused"}
          </button>
          <button
            type="button"
            onClick={() => void refresh()}
            aria-label="Refresh ledger"
            className="grid size-8 place-items-center border border-rule bg-ink/40 text-muted/70 transition-colors hover:border-proof/30 hover:text-proof"
          >
            <RefreshCw aria-hidden className="size-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </header>

      {error ? (
        <p
          role="alert"
          className="border-b border-breach/30 bg-breach/10 px-5 py-2 font-mono text-[10px] text-breach"
        >
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="px-5 py-12 text-center font-mono text-[10px] uppercase tracking-[0.16em] text-muted/50">
          Reading ledger…
        </p>
      ) : entries.length === 0 ? (
        <p className="px-5 py-12 text-center font-mono text-[10px] uppercase tracking-[0.16em] text-muted/50">
          No ledger entries yet
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse">
            <thead>
              <tr className="sticky top-0 z-10 border-b border-rule bg-vault/95 text-left font-mono text-[8px] uppercase tracking-[0.18em] text-muted/45 backdrop-blur-sm">
                <th scope="col" className="px-5 py-2.5 font-normal">
                  Seq
                </th>
                <th scope="col" className="px-3 py-2.5 font-normal">
                  Event
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-normal">
                  Amount
                </th>
                <th scope="col" className="px-3 py-2.5 font-normal">
                  Balance
                </th>
                <th scope="col" className="px-3 py-2.5 font-normal">
                  Hash chain
                </th>
                <th scope="col" className="px-5 py-2.5 text-right font-normal">
                  Recorded
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, index) => (
                <tr
                  key={entry.id}
                  style={{ animationDelay: `${Math.min(index, 8) * 30}ms` }}
                  className="animate-ledger-in group border-b border-rule/50 transition-colors last:border-0 hover:bg-signal/[0.03]"
                >
                  <td className="relative px-5 py-2.5 font-mono text-[10px] text-muted/50 tnum">
                    <span
                      aria-hidden
                      className="absolute inset-y-0 left-0 w-0.5 bg-signal opacity-0 transition-opacity group-hover:opacity-100"
                    />
                    #{entry.sequence}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`font-mono text-[11px] ${eventTone(entry.event_type)}`}
                    >
                      {entry.event_type}
                    </span>
                    <span className="ml-2 inline-block align-middle">
                      <span
                        className={`border px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.14em] ${OUTCOME_STYLE[entry.outcome]}`}
                      >
                        {entry.outcome}
                      </span>
                    </span>
                    {entry.tool_name ? (
                      <span className="ml-2 font-mono text-[9px] text-muted/40">
                        {entry.tool_name}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-[11px] whitespace-nowrap tnum">
                    {entry.amount_minor === null ? (
                      <span className="text-muted/25">—</span>
                    ) : (
                      <span
                        className={
                          MOVEMENT_EVENTS.has(entry.event_type)
                            ? "text-paper"
                            : "text-muted/60"
                        }
                      >
                        {formatMoney(entry.amount_minor, entry.currency ?? "USD")}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <BalanceDelta entry={entry} />
                  </td>
                  <td className="px-3 py-2.5">
                    <HashCell entry={entry} />
                  </td>
                  <td className="px-5 py-2.5 text-right font-mono text-[10px] whitespace-nowrap text-muted/50 tnum">
                    {formatDateTime(entry.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
