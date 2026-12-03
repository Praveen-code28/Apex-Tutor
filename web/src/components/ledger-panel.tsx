"use client";

import { useEffect, useRef, useState } from "react";

import { formatDateTime, formatMoney } from "@/lib/format";
import type { AuditLogEntry } from "@/lib/types";

/**
 * The audit ledger as a vertical statement, not a squeezed table.
 *
 * A newly observed deduction gets one wash and one drawn thread. The ledger is
 * append-only because a Postgres trigger rejects UPDATE and DELETE, which is
 * stated in the panel rather than implied. The list is bounded so the record
 * cannot push the rest of the desk off the page; it scrolls and says so.
 */
export function LedgerPanel({
  entries,
  total,
  loading,
  error,
  live,
  onToggleLive,
  onRefresh,
}: {
  entries: AuditLogEntry[];
  total: number;
  loading: boolean;
  error: string | null;
  live: boolean;
  onToggleLive: () => void;
  onRefresh: () => void;
}) {
  const previousNewest = useRef<string | null>(null);
  const initialised = useRef(false);
  const listRef = useRef<HTMLUListElement | null>(null);
  const [enteredId, setEnteredId] = useState<string | null>(null);

  useEffect(() => {
    const newest =
      entries.find((entry) => entry.event_type === "treasury.deduction") ?? null;

    if (!initialised.current) {
      // Wait for the first real payload. The initial render is empty while the
      // fetch is in flight; treating that as "no previous deduction" would
      // replay the newest historical row as if it had just been written.
      if (entries.length === 0) return;
      initialised.current = true;
      previousNewest.current = newest?.id ?? null;
      return;
    }

    if (newest && newest.id !== previousNewest.current) {
      previousNewest.current = newest.id;
      setEnteredId(newest.id);
      listRef.current?.scrollTo({ top: 0 });
      const timer = window.setTimeout(() => setEnteredId(null), 1200);
      return () => window.clearTimeout(timer);
    }
  }, [entries]);

  return (
    <section
      aria-labelledby="ledger-heading"
      className="ledger-panel flex min-h-0 flex-col border border-rule bg-chalk"
    >
      <div className="panel-inner flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="type-small text-slate">Audit ledger</p>
          <h3 id="ledger-heading" className="type-ui font-medium text-ink">
            {total} {total === 1 ? "entry" : "entries"}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {entries.length > 0 ? (
            <label className="tap flex cursor-pointer items-center gap-1.5 type-small text-slate">
              <input
                type="checkbox"
                className="ledger-density-toggle size-3 accent-[var(--press)]"
                aria-label="Use compact ledger rows"
              />
              Compact
            </label>
          ) : null}
          <button
            type="button"
            onClick={onToggleLive}
            aria-pressed={live}
            aria-label={live ? "Pause live updates" : "Resume live updates"}
            className="tap type-small text-press underline-offset-4 hover:underline"
          >
            {live ? "Live" : "Paused"}
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="tap type-small text-press underline-offset-4 hover:underline"
          >
            Refresh
          </button>
        </div>
      </div>

      <p className="panel-inner border-t border-rule type-small text-slate">
        Append-only. UPDATE and DELETE are rejected by a trigger.
      </p>

      {error ? (
        <p
          role="alert"
          className="panel-inner border-t border-rule type-small text-seal"
        >
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="panel-inner border-t border-rule type-small text-slate">
          Reading the ledger.
        </p>
      ) : entries.length === 0 ? (
        <p className="panel-inner border-t border-rule type-small text-slate">
          No ledger entries yet. Start a workflow to write the first row.
        </p>
      ) : (
        <ul
          ref={listRef}
          tabIndex={0}
          aria-label="Audit ledger entries"
          className="max-h-[420px] overflow-y-auto border-t border-rule"
        >
          {entries.map((entry) => {
            const deduction = entry.event_type === "treasury.deduction";
            const amount =
              entry.amount_minor === null
                ? "No amount"
                : formatMoney(entry.amount_minor, entry.currency ?? "USD");
            const hasBalance =
              entry.balance_before_minor !== null ||
              entry.balance_after_minor !== null;

            return (
              <li
                key={entry.id}
                data-testid="ledger-row"
                data-event-type={entry.event_type}
                data-deduction={deduction ? "true" : undefined}
                className={`border-b border-rule px-4 py-3 last:border-b-0 sm:px-5 ${
                  enteredId === entry.id ? "ledger-entry-new" : ""
                }`}
              >
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span className="nums type-small shrink-0 text-slate">
                    #{entry.sequence}
                  </span>
                  <span className="type-small shrink-0 text-ink">
                    {entry.event_type}
                  </span>
                  {entry.outcome !== "allow" ? (
                    <span className="type-small shrink-0 text-seal">
                      {entry.outcome}
                    </span>
                  ) : null}
                  <span
                    data-testid={deduction ? "ledger-deduction" : undefined}
                    className="nums ml-auto type-small text-ink"
                  >
                    {amount}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="nums type-small text-slate">
                    {hasBalance
                      ? `${formatMoney(
                          entry.balance_before_minor ?? 0,
                          entry.currency ?? "USD",
                        )} \u2192 ${formatMoney(
                          entry.balance_after_minor ?? 0,
                          entry.currency ?? "USD",
                        )}`
                      : "No balance movement"}
                  </span>
                  <span
                    className="nums type-small text-slate"
                    title={`prev ${entry.prev_hash ?? "genesis"} / entry ${entry.entry_hash}`}
                  >
                    {entry.prev_hash
                      ? `${entry.prev_hash.slice(0, 8)}…`
                      : "genesis"}
                    {" / "}
                    {entry.entry_hash.slice(0, 8)}…
                  </span>
                </div>
                <p className="nums mt-1 type-small text-slate">
                  {formatDateTime(entry.created_at)}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      {entries.length > 0 && total > entries.length ? (
        <p className="panel-inner border-t border-rule type-small text-slate">
          Showing the newest {entries.length} of {total}. Scroll the list for
          older entries.
        </p>
      ) : null}
    </section>
  );
}
