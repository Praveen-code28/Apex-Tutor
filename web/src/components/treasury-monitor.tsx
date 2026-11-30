"use client";

import { Lock, Plus, RefreshCw, Wallet as WalletIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { ClientApiError } from "@/lib/client-http";
import { formatMoney } from "@/lib/format";
import {
  creditWallet,
  fetchAgents,
  fetchWallet,
} from "@/lib/observability-client";
import type { Agent, Wallet } from "@/lib/types";

/**
 * Treasury Monitor.
 *
 * Shows every agent wallet in one place: the spendable balance, the running
 * daily and monthly spend against the ceilings, and the per-transaction cap.
 * A ceiling of zero means "unlimited" on the server, so it is rendered as
 * such instead of as a zero-length bar.
 */

type Props = {
  initialAgents: Agent[];
  /** Poll interval in milliseconds. Set to 0 to disable polling. */
  refreshMs?: number;
};

const STATUS_STYLE: Record<
  Agent["status"],
  { dot: string; pill: string; label: string }
> = {
  active: {
    dot: "bg-signal",
    pill: "border-signal/30 bg-signal/5 text-signal",
    label: "active",
  },
  suspended: {
    dot: "bg-seal",
    pill: "border-seal/30 bg-seal/5 text-seal",
    label: "suspended",
  },
  revoked: {
    dot: "bg-breach",
    pill: "border-breach/30 bg-breach/5 text-breach",
    label: "revoked",
  },
};

function ceilingLabel(limit: number, currency: string): string {
  return limit === 0 ? "unlimited" : formatMoney(limit, currency);
}

function UsageBar({
  label,
  spent,
  limit,
  currency,
}: {
  label: string;
  spent: number;
  limit: number;
  currency: string;
}) {
  const unlimited = limit === 0;
  const ratio = unlimited ? 0 : Math.min(1, spent / limit);
  const pct = unlimited ? 0 : Math.min(100, (spent / limit) * 100);
  const tone =
    ratio >= 1 ? "bg-breach" : ratio >= 0.75 ? "bg-seal" : "bg-signal";
  const readout =
    ratio >= 1 ? "text-breach" : ratio >= 0.75 ? "text-seal" : "text-muted/50";

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted/50">
          {label}
        </span>
        <span
          className={`font-mono text-[9px] uppercase tracking-[0.14em] tnum ${readout}`}
        >
          {unlimited ? "no ceiling" : `${pct.toFixed(0)}%`}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        className="relative mt-1.5 h-1.5 overflow-hidden bg-rule/60"
      >
        {unlimited ? (
          <div className="h-full w-1/3 bg-proof/30" />
        ) : (
          <div
            className={`h-full ${tone} transition-[width] duration-500`}
            style={{ width: `${Math.max(pct, pct > 0 ? 2 : 0)}%` }}
          />
        )}
        {!unlimited ? (
          <span
            aria-hidden
            className="absolute inset-y-0 left-3/4 w-px bg-ink/70"
          />
        ) : null}
      </div>
      <p className="mt-1 font-mono text-[10px] text-muted/55 tnum">
        {formatMoney(spent, currency)}{" "}
        <span className="text-muted/25">/</span>{" "}
        {unlimited ? "unlimited" : formatMoney(limit, currency)}
      </p>
    </div>
  );
}

function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="min-w-0 bg-vault px-3 py-2.5">
      <dt className="font-mono text-[8px] uppercase tracking-[0.16em] text-muted/45">
        {label}
      </dt>
      <dd className="mt-1 truncate font-mono text-[11px] text-paper tnum">
        {value}
      </dd>
      {hint ? (
        <dd className="mt-0.5 truncate font-mono text-[8px] uppercase tracking-[0.12em] text-muted/35">
          {hint}
        </dd>
      ) : null}
    </div>
  );
}

export function TreasuryMonitor({ initialAgents, refreshMs = 15000 }: Props) {
  const [agents, setAgents] = useState<Agent[]>(initialAgents);
  const [wallets, setWallets] = useState<Record<string, Wallet>>({});
  const [error, setError] = useState<string | null>(null);
  const [busyAgent, setBusyAgent] = useState<string | null>(null);
  const [creditAmount, setCreditAmount] = useState("100.00");

  const refresh = useCallback(async () => {
    try {
      const list = await fetchAgents();
      setAgents(list.items);
      const next: Record<string, Wallet> = {};
      for (const agent of list.items) {
        try {
          next[agent.id] = await fetchWallet(agent.id);
        } catch {
          // A wallet that cannot be read must not blank out the whole panel.
        }
      }
      setWallets(next);
      setError(null);
    } catch (failure) {
      setError(
        failure instanceof ClientApiError
          ? failure.message
          : "The treasury could not be reached.",
      );
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!refreshMs) return;
    const timer = setInterval(() => {
      void refresh();
    }, refreshMs);
    return () => clearInterval(timer);
  }, [refresh, refreshMs]);

  const totals = useMemo(() => {
    let balance = 0;
    let spentDaily = 0;
    let spentMonthly = 0;
    for (const agent of agents) {
      const wallet = wallets[agent.id];
      balance += wallet?.balance_minor ?? agent.budget_balance_minor;
      spentDaily += wallet?.spent_daily_minor ?? agent.budget_spent_daily_minor;
      spentMonthly +=
        wallet?.spent_monthly_minor ?? agent.budget_spent_monthly_minor;
    }
    return { balance, spentDaily, spentMonthly };
  }, [agents, wallets]);

  async function onCredit(agent: Agent) {
    if (busyAgent) return;
    const minor = Math.round(Number(creditAmount) * 100);
    if (!Number.isSafeInteger(minor) || minor <= 0) {
      setError("Enter a top-up amount greater than zero.");
      return;
    }
    setBusyAgent(agent.id);
    setError(null);
    try {
      const wallet = await creditWallet(agent.id, minor, "dashboard_top_up");
      setWallets((current) => ({ ...current, [agent.id]: wallet }));
    } catch (failure) {
      setError(
        failure instanceof ClientApiError
          ? failure.message
          : "The top-up was rejected.",
      );
    } finally {
      setBusyAgent(null);
    }
  }

  return (
    <section
      aria-labelledby="treasury-heading"
      className="overflow-hidden border border-rule bg-vault/60"
    >
      <header className="border-b border-rule">
        <div className="flex flex-wrap items-start justify-between gap-5 px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center border border-signal/25 bg-signal/5 text-signal">
              <WalletIcon aria-hidden className="size-4" strokeWidth={1.5} />
            </span>
            <div>
              <p className="font-mono text-[9px] uppercase tracking-[0.22em] text-muted/50">
                Treasury / Statement
              </p>
              <h2
                id="treasury-heading"
                className="mt-1 scroll-mt-24 font-mono text-[11px] uppercase tracking-[0.18em] text-paper"
              >
                Treasury monitor
              </h2>
            </div>
          </div>

          <div className="flex items-start gap-4">
            <div className="text-right">
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted/50">
                Total balance
              </p>
              <p className="mt-1 font-mono text-2xl leading-none text-signal tnum">
                {formatMoney(totals.balance, "USD")}
              </p>
              <p className="mt-1.5 font-mono text-[8px] uppercase tracking-[0.14em] text-muted/40">
                {agents.length} wallet{agents.length === 1 ? "" : "s"} · usd
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refresh()}
              aria-label="Refresh treasury"
              className="grid size-8 place-items-center border border-rule bg-ink/40 text-muted/70 transition-colors hover:border-signal/30 hover:text-signal"
            >
              <RefreshCw aria-hidden className="size-3.5" strokeWidth={1.5} />
            </button>
          </div>
        </div>
        <p className="border-t border-rule-soft px-5 py-2 font-mono text-[10px] text-muted/50">
          Atomic ledger · every debit is authorised before it is charged
        </p>
      </header>

      {error ? (
        <p
          role="alert"
          className="border-b border-breach/30 bg-breach/10 px-5 py-2 font-mono text-[10px] text-breach"
        >
          {error}
        </p>
      ) : null}

      {agents.length === 0 ? (
        <p className="px-5 py-12 text-center font-mono text-[10px] uppercase tracking-[0.16em] text-muted/50">
          No agents · mint one to open a wallet
        </p>
      ) : (
        <ul className="divide-y divide-rule/70">
          {agents.map((agent) => {
            const wallet = wallets[agent.id];
            const currency = wallet?.currency ?? agent.currency;
            const balance = wallet?.balance_minor ?? agent.budget_balance_minor;
            const spentDaily =
              wallet?.spent_daily_minor ?? agent.budget_spent_daily_minor;
            const spentMonthly =
              wallet?.spent_monthly_minor ?? agent.budget_spent_monthly_minor;
            const limitDaily =
              wallet?.limit_daily_minor ?? agent.spend_limit_daily_minor;
            const limitMonthly =
              wallet?.limit_monthly_minor ?? agent.spend_limit_monthly_minor;
            const limitPerTx =
              wallet?.limit_per_tx_minor ?? agent.spend_limit_per_tx_minor;
            const status = STATUS_STYLE[agent.status];

            return (
              <li
                key={agent.id}
                className="px-5 py-5 transition-colors hover:bg-paper/[0.015]"
              >
                <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1.35fr)_minmax(0,0.85fr)] lg:items-start">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="relative flex size-1.5 shrink-0">
                        {agent.status === "active" ? (
                          <span
                            aria-hidden
                            className="absolute inline-flex size-full animate-ping rounded-full bg-signal/50"
                          />
                        ) : null}
                        <span
                          className={`relative inline-flex size-1.5 rounded-full ${status.dot}`}
                        />
                      </span>
                      <h3 className="truncate text-sm font-medium tracking-tight text-paper">
                        {agent.name}
                      </h3>
                      <span
                        className={`shrink-0 border px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.14em] ${status.pill}`}
                      >
                        {status.label}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-muted/40">
                      Agent wallet · {currency}
                    </p>
                    <p className="mt-3 font-mono text-3xl leading-none text-paper tnum">
                      {formatMoney(balance, currency)}
                    </p>
                    <p className="mt-1.5 font-mono text-[8px] uppercase tracking-[0.16em] text-muted/35">
                      Spendable balance
                    </p>
                  </div>

                  <div className="space-y-3.5">
                    <UsageBar
                      label="Daily ceiling"
                      spent={spentDaily}
                      limit={limitDaily}
                      currency={currency}
                    />
                    <UsageBar
                      label="Monthly ceiling"
                      spent={spentMonthly}
                      limit={limitMonthly}
                      currency={currency}
                    />
                  </div>

                  <dl className="grid grid-cols-2 gap-px self-start border border-rule/70 bg-rule/40">
                    <Metric
                      label="Per tx"
                      value={ceilingLabel(limitPerTx, currency)}
                    />
                    <Metric
                      label="Scope"
                      value={`${agent.scopes.length} grant${agent.scopes.length === 1 ? "" : "s"}`}
                      hint={agent.requires_hitl ? "HITL enforced" : "auto-approve"}
                    />
                  </dl>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-rule-soft pt-3">
                  <p className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-muted/40">
                    <Lock aria-hidden className="size-3" strokeWidth={1.5} />
                    Debit requires{" "}
                    {agent.requires_hitl ? "owner approval" : "policy check"}
                  </p>

                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor={`credit-${agent.id}`}
                      className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted/40"
                    >
                      Credit
                    </label>
                    <div className="flex items-center border border-rule bg-ink/60 transition-colors focus-within:border-signal/50">
                      <span
                        aria-hidden
                        className="pl-2 font-mono text-[11px] text-muted/40"
                      >
                        +
                      </span>
                      <input
                        id={`credit-${agent.id}`}
                        type="text"
                        inputMode="decimal"
                        value={creditAmount}
                        onChange={(event) => setCreditAmount(event.target.value)}
                        aria-label={`Top-up amount for ${agent.name}`}
                        className="w-20 bg-transparent px-1.5 py-1.5 font-mono text-[11px] text-paper outline-none tnum"
                      />
                      <span className="pr-2 font-mono text-[8px] uppercase tracking-[0.14em] text-muted/35">
                        USD
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onCredit(agent)}
                      disabled={busyAgent !== null}
                      className="flex items-center gap-1.5 border border-signal/30 bg-signal/10 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-signal transition-colors hover:bg-signal/20 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Plus aria-hidden className="size-3" strokeWidth={2} />
                      {busyAgent === agent.id ? "Funding…" : "Top up"}
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
