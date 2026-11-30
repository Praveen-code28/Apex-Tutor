"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { createAgent } from "@/lib/agents-client";
import { ClientApiError } from "@/lib/client-http";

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

function minorHint(value: string): string {
  const minor = toMinor(value);
  return minor === null ? "invalid amount" : `${minor} minor units`;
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
      setError(`"${invalid}" is not a valid scope. Use domain:action, e.g. treasury:debit.`);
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
      setError("Spend limits must be positive amounts with at most two decimals.");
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
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <div className="space-y-2">
        <label
          htmlFor="agent-name"
          className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted"
        >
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
          className="w-full rounded-sm border border-line bg-background/60 px-3 py-2 font-mono text-sm outline-none transition-colors placeholder:text-muted/40 focus:border-accent/60 focus:bg-background disabled:opacity-60"
        />
      </div>

      <div className="space-y-2">
        <label
          htmlFor="agent-description"
          className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted"
        >
          Purpose <span className="text-muted/40">optional</span>
        </label>
        <input
          id="agent-description"
          type="text"
          maxLength={1024}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          disabled={busy}
          placeholder="Pays vendor invoices"
          className="w-full rounded-sm border border-line bg-background/60 px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted/40 focus:border-accent/60 focus:bg-background disabled:opacity-60"
        />
      </div>

      <fieldset className="space-y-2">
        <legend className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
          Scopes
        </legend>
        <div className="flex flex-wrap gap-1.5">
          {PRESET_SCOPES.map((preset) => {
            const active = scopes.includes(preset.scope);
            return (
              <button
                key={preset.scope}
                type="button"
                aria-pressed={active}
                onClick={() => toggleScope(preset.scope)}
                disabled={busy}
                className={`rounded-full border px-2.5 py-1 font-mono text-[10px] tracking-[0.04em] transition-colors ${
                  active
                    ? "border-accent/40 bg-accent/10 text-accent"
                    : "border-line bg-vault text-muted hover:text-foreground"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        {scopes.length > 0 ? (
          <p className="font-mono text-[10px] leading-relaxed text-muted/60">
            {scopes.join(" · ")}
          </p>
        ) : (
          <p className="font-mono text-[10px] text-seal/80">
            No scopes granted.
          </p>
        )}
        <div className="flex gap-1.5">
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
            className="min-w-0 flex-1 rounded-sm border border-line bg-background/60 px-2.5 py-1.5 font-mono text-[11px] outline-none transition-colors placeholder:text-muted/40 focus:border-accent/60 disabled:opacity-60"
          />
          <button
            type="button"
            onClick={addCustomScope}
            disabled={busy || !customScope.trim()}
            className="rounded-sm border border-line bg-vault px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted transition-colors hover:text-foreground disabled:opacity-40"
          >
            Add
          </button>
        </div>
      </fieldset>

      <div className="space-y-2">
        <label
          htmlFor="agent-currency"
          className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted"
        >
          Settlement currency
        </label>
        <select
          id="agent-currency"
          value={currency}
          onChange={(event) => setCurrency(event.target.value)}
          disabled={busy}
          className="w-full rounded-sm border border-line bg-background/60 px-3 py-2 font-mono text-sm outline-none transition-colors focus:border-accent/60 disabled:opacity-60"
        >
          {CURRENCIES.map((code) => (
            <option key={code} value={code} className="bg-vault">
              {code}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
          Spend ceilings
        </span>
        <div className="grid grid-cols-3 gap-2">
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
            <div key={field.id} className="space-y-1">
              <label
                htmlFor={field.id}
                className="block font-mono text-[9px] uppercase tracking-[0.1em] text-muted/60"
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
                className="w-full rounded-sm border border-line bg-background/60 px-2 py-1.5 font-mono text-xs outline-none transition-colors focus:border-accent/60 disabled:opacity-60"
              />
              <p className="truncate font-mono text-[9px] text-muted/45">
                {minorHint(field.value)}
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
        className="flex w-full items-center justify-between gap-3 rounded-sm border border-line bg-background/40 px-3 py-2.5 text-left transition-colors hover:border-line disabled:opacity-60"
      >
        <span>
          <span className="block text-xs font-medium">Human in the loop</span>
          <span className="mt-0.5 block text-[10px] leading-relaxed text-muted">
            Require owner approval for debits above policy
          </span>
        </span>
        <span
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
            hitl ? "border-accent/50 bg-accent/20" : "border-line bg-vault"
          }`}
        >
          <span
            className={`size-3.5 rounded-full transition-transform ${
              hitl
                ? "translate-x-[18px] bg-accent"
                : "translate-x-[3px] bg-muted/60"
            }`}
          />
        </span>
      </button>

      {error ? (
        <p
          role="alert"
          className="rounded-sm border border-breach/30 bg-breach/10 px-3 py-2 text-[11px] leading-relaxed text-breach"
        >
          {error}
        </p>
      ) : null}

      {created ? (
        <p
          role="status"
          className="rounded-sm border border-accent/30 bg-accent/10 px-3 py-2 text-[11px] leading-relaxed text-accent"
        >
          Minted <span className="font-mono">{created}</span>. The ed25519 seed
          is wrapped with AES-256-GCM; only ciphertext is stored.
        </p>
      ) : null}

      <button
        type="submit"
        disabled={busy}
        aria-busy={busy}
        className="w-full rounded-sm bg-accent px-4 py-2.5 text-sm font-medium text-ink transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? "Minting passport…" : "Mint agent"}
      </button>
    </form>
  );
}
