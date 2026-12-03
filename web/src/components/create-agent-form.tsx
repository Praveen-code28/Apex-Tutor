"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { createAgent } from "@/lib/agents-client";
import { ClientApiError } from "@/lib/client-http";
import { formatMoney } from "@/lib/format";

const PRESET_SCOPES = [
  { scope: "treasury:read", label: "Read balance" },
  { scope: "treasury:debit", label: "Debit funds" },
  { scope: "policy:read", label: "Read policy" },
  { scope: "tools:e2b:execute", label: "Run sandbox code" },
  { scope: "tools:search:query", label: "Web search" },
] as const;

const CURRENCIES = ["USD", "EUR", "GBP", "INR", "SGD"] as const;

const SCOPE_RE = /^[a-z][a-z0-9_]*(:[a-z0-9_*]+)+$/;

function toMinor(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{0,2})?$/.test(trimmed)) return null;
  const amount = Math.round(Number(trimmed) * 100);
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
}

function minorHint(value: string, currency: string): string {
  const minor = toMinor(value);
  return minor === null ? "Invalid amount" : formatMoney(minor, currency);
}

export function CreateAgentForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [scopes, setScopes] = useState<string[]>(["treasury:read"]);
  const [customScope, setCustomScope] = useState("");
  const [currency, setCurrency] = useState<string>("USD");
  const [perTx, setPerTx] = useState("5.00");
  const [daily, setDaily] = useState("100.00");
  const [monthly, setMonthly] = useState("1000.00");
  const [hitl, setHitl] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  function toggleScope(scope: string) {
    setScopes((current) =>
      current.includes(scope)
        ? current.filter((item) => item !== scope)
        : [...current, scope],
    );
  }

  function addCustomScope() {
    const candidates = customScope
      .split(/[\s,]+/)
      .map((value) => value.trim())
      .filter(Boolean);
    if (candidates.length === 0) return;

    const invalid = candidates.find((value) => !SCOPE_RE.test(value));
    if (invalid) {
      setError(
        `"${invalid}" is not a valid scope. Use domain:action, e.g. treasury:debit.`,
      );
      return;
    }
    setScopes((current) => Array.from(new Set([...current, ...candidates])));
    setCustomScope("");
    setError(null);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setCreated(null);

    if (!name.trim()) {
      setError("Give the agent a name.");
      return;
    }
    if (scopes.length === 0) {
      setError("Grant at least one scope. An agent with no scopes cannot act.");
      return;
    }

    const perTxMinor = toMinor(perTx);
    const dailyMinor = toMinor(daily);
    const monthlyMinor = toMinor(monthly);
    if (perTxMinor === null || dailyMinor === null || monthlyMinor === null) {
      setError(
        "Spend limits must be positive amounts with at most two decimals.",
      );
      return;
    }
    if (!(perTxMinor <= dailyMinor && dailyMinor <= monthlyMinor)) {
      setError("Ceilings must be ordered: per-transaction ≤ daily ≤ monthly.");
      return;
    }

    setBusy(true);
    try {
      const agent = await createAgent({
        name: name.trim(),
        description: description.trim() || null,
        scopes,
        currency,
        spend_limit_per_tx_minor: perTxMinor,
        spend_limit_daily_minor: dailyMinor,
        spend_limit_monthly_minor: monthlyMinor,
        requires_hitl: hitl,
      });
      setCreated(agent.name);
      setName("");
      setDescription("");
      setCustomScope("");
      router.refresh();
    } catch (failure) {
      setError(
        failure instanceof ClientApiError
          ? failure.message
          : "The agent could not be minted.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="agent-name" className="type-small text-slate">
          Name
        </label>
        <input
          id="agent-name"
          type="text"
          required
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={busy}
          placeholder="treasury-bot"
          className="field mt-1"
        />
      </div>

      <div>
        <label htmlFor="agent-description" className="type-small text-slate">
          Purpose <span className="text-slate">(optional)</span>
        </label>
        <input
          id="agent-description"
          type="text"
          maxLength={1024}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          disabled={busy}
          placeholder="Pays vendor invoices"
          className="field mt-1"
        />
      </div>

      <fieldset>
        <legend className="type-small text-slate">Scopes</legend>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {PRESET_SCOPES.map((preset) => {
            const active = scopes.includes(preset.scope);
            return (
              <button
                key={preset.scope}
                type="button"
                aria-pressed={active}
                onClick={() => toggleScope(preset.scope)}
                disabled={busy}
                className={`tap border px-2.5 py-1 type-small transition-colors ${
                  active
                    ? "border-ink bg-ink/5 text-ink"
                    : "border-rule text-slate hover:border-slate hover:text-ink"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        {scopes.length > 0 ? (
          <p className="mt-1.5 type-small leading-relaxed text-slate">
            {scopes.join(" · ")}
          </p>
        ) : (
          <p className="mt-1.5 type-small text-seal">No scopes granted.</p>
        )}
        <div className="mt-1.5 flex gap-1.5">
          <input
            type="text"
            value={customScope}
            onChange={(event) => setCustomScope(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addCustomScope();
              }
            }}
            disabled={busy}
            placeholder="custom:scope"
            aria-label="Custom scope"
            className="field min-w-0 flex-1"
          />
          <button
            type="button"
            onClick={addCustomScope}
            disabled={busy || !customScope.trim()}
            className="btn btn-quiet"
          >
            Add
          </button>
        </div>
      </fieldset>

      <div>
        <label htmlFor="agent-currency" className="type-small text-slate">
          Settlement currency
        </label>
        <select
          id="agent-currency"
          value={currency}
          onChange={(event) => setCurrency(event.target.value)}
          disabled={busy}
          className="field mt-1"
        >
          {CURRENCIES.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
      </div>

      <div>
        <span className="type-small text-slate">Spend ceilings</span>
        <div className="mt-1 grid gap-2 sm:grid-cols-3">
          {[
            { id: "per-tx", label: "Per tx", value: perTx, set: setPerTx },
            { id: "daily", label: "Daily", value: daily, set: setDaily },
            {
              id: "monthly",
              label: "Monthly",
              value: monthly,
              set: setMonthly,
            },
          ].map((field) => (
            <div key={field.id}>
              <label
                htmlFor={field.id}
                className="block type-small text-slate"
              >
                {field.label}
              </label>
              <input
                id={field.id}
                type="text"
                inputMode="decimal"
                value={field.value}
                onChange={(event) => field.set(event.target.value)}
                disabled={busy}
                className="field field-tight nums mt-1"
              />
              <p className="mt-1 type-small text-slate">
                {minorHint(field.value, currency)}
              </p>
            </div>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setHitl((value) => !value)}
        aria-pressed={hitl}
        disabled={busy}
        className="flex w-full items-center justify-between gap-3 border border-rule px-3 py-2.5 text-left transition-colors hover:border-slate disabled:opacity-60"
      >
        <span>
          <span className="block type-ui font-medium text-ink">
            Human in the loop
          </span>
          <span className="mt-0.5 block type-small leading-relaxed text-slate">
            Require owner approval for debits above policy
          </span>
        </span>
        <span
          aria-hidden
          className={`grid size-5 shrink-0 place-items-center border ${
            hitl ? "border-ink bg-ink text-chalk" : "border-rule text-transparent"
          }`}
        >
          <span className="type-small leading-none">✓</span>
        </span>
      </button>

      {error ? (
        <p
          role="alert"
          className="border border-seal px-3 py-2 type-small leading-relaxed text-seal"
        >
          {error}
        </p>
      ) : null}

      {created ? (
        <p
          role="status"
          className="border border-rule bg-ink/5 px-3 py-2 type-small leading-relaxed text-ink"
        >
          Minted {created}. The ed25519 seed is wrapped with AES-256-GCM; only
          ciphertext is stored.
        </p>
      ) : null}

      <button
        type="submit"
        disabled={busy}
        aria-busy={busy}
        className="btn btn-primary w-full"
      >
        {busy ? "Minting Agent Passport" : "Mint agent"}
      </button>
    </form>
  );
}
