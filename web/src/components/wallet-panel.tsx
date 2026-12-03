"use client";

import { useState, type FormEvent } from "react";

import { formatMoney } from "@/lib/format";
import type { Agent, Wallet } from "@/lib/types";

type Total = { currency: string; minor: number };

function Usage({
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
  const over = !unlimited && ratio >= 1;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="type-small text-slate">{label}</span>
        <span
          className={`nums type-small ${over ? "text-seal" : "text-slate"}`}
        >
          {unlimited ? "No ceiling" : `${pct.toFixed(0)}%`}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={unlimited ? undefined : 0}
        aria-valuemax={unlimited ? undefined : 100}
        aria-valuenow={unlimited ? undefined : Math.round(pct)}
        aria-valuetext={
          unlimited
            ? "No ceiling"
            : `${formatMoney(spent, currency)} of ${formatMoney(limit, currency)}`
        }
        className="mt-1 h-1 w-full bg-rule"
      >
        {unlimited ? (
          <div className="h-full w-1/3 bg-slate" />
        ) : (
          <div
            className={`h-full ${over ? "bg-seal" : "bg-ink"}`}
            style={{ width: `${unlimited ? 0 : Math.max(pct, pct > 0 ? 2 : 0)}%` }}
          />
        )}
      </div>
      <p className="nums mt-1 type-small text-slate">
        {formatMoney(spent, currency)} of{" "}
        {unlimited ? "no ceiling" : formatMoney(limit, currency)}
      </p>
    </div>
  );
}

export function WalletPanel({
  agent,
  wallet,
  totals,
  pending,
  error,
  onTopUp,
  onRefresh,
}: {
  agent: Agent | null;
  wallet: Wallet | null;
  totals: Total[];
  pending: boolean;
  error: string | null;
  onTopUp: (amountMinor: number) => void;
  onRefresh: () => void;
}) {
  const [amount, setAmount] = useState("100.00");
  const [localError, setLocalError] = useState<string | null>(null);

  const currency = wallet?.currency ?? agent?.currency ?? "USD";
  const balance = wallet?.balance_minor ?? agent?.budget_balance_minor ?? null;
  const spentDaily =
    wallet?.spent_daily_minor ?? agent?.budget_spent_daily_minor ?? 0;
  const spentMonthly =
    wallet?.spent_monthly_minor ?? agent?.budget_spent_monthly_minor ?? 0;
  const limitDaily = wallet?.limit_daily_minor ?? agent?.spend_limit_daily_minor ?? 0;
  const limitMonthly =
    wallet?.limit_monthly_minor ?? agent?.spend_limit_monthly_minor ?? 0;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = amount.trim();
    if (!/^\d+(\.\d{0,2})?$/.test(trimmed)) {
      setLocalError("Enter a top-up amount greater than zero.");
      return;
    }
    const minor = Math.round(Number(trimmed) * 100);
    if (!Number.isSafeInteger(minor) || minor <= 0) {
      setLocalError("Enter a top-up amount greater than zero.");
      return;
    }
    setLocalError(null);
    onTopUp(minor);
  }

  return (
    <section
      aria-labelledby="wallet-heading"
      className="border border-rule bg-chalk"
    >
      <div className="panel-inner flex items-baseline justify-between gap-3">
        <div>
          <p className="type-small text-slate">Treasury wallet</p>
          <h3 id="wallet-heading" className="type-ui font-medium text-ink">
            {agent ? agent.name : "No agent selected"}
          </h3>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="tap type-small text-press underline-offset-4 hover:underline"
        >
          Refresh
        </button>
      </div>

      <div className="border-t border-rule panel-inner">
        <p
          data-testid="treasury-balance"
          className="nums font-serif text-[28px] leading-none text-ink"
        >
          {balance !== null ? formatMoney(balance, currency) : "Not read"}
        </p>
        <p className="mt-1 type-small text-slate">
          Spendable balance
        </p>
      </div>

      <dl className="panel-inner border-t border-rule">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="type-small text-slate">All agent wallets</dt>
          <dd data-testid="treasury-total" className="nums text-right type-small">
            {totals.length === 0 ? (
              <span className="text-slate">No wallets</span>
            ) : (
              totals.map((total) => (
                <span key={total.currency} className="block text-ink">
                  {formatMoney(total.minor, total.currency)}
                </span>
              ))
            )}
          </dd>
        </div>
      </dl>

      <div className="border-t border-rule panel-inner space-y-3">
        <Usage
          label="Daily spend"
          spent={spentDaily}
          limit={limitDaily}
          currency={currency}
        />
        <Usage
          label="Monthly spend"
          spent={spentMonthly}
          limit={limitMonthly}
          currency={currency}
        />
      </div>

      <form onSubmit={submit} className="panel-inner border-t border-rule">
        <label htmlFor="top-up-amount" className="type-small text-slate">
          Top up amount ({currency})
        </label>
        <div className="mt-1 flex gap-2">
          <input
            id="top-up-amount"
            name="top-up-amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            disabled={pending || !agent}
            className="field nums min-w-0 flex-1"
            aria-label={`Top-up amount for ${agent ? agent.name : "the selected agent"}`}
          />
          <button
            type="submit"
            disabled={pending || !agent}
            className="btn btn-quiet shrink-0"
          >
            {pending ? "Topping up" : "Top up"}
          </button>
        </div>
      </form>

      {localError || error ? (
        <p role="alert" className="panel-inner border-t border-rule type-small text-seal">
          {localError ?? error}
        </p>
      ) : null}
    </section>
  );
}
