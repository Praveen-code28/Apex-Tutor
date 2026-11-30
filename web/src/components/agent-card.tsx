"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { issuePassport, revokeAgent } from "@/lib/agents-client";
import { ClientApiError } from "@/lib/client-http";
import { formatDateTime, formatMoney } from "@/lib/format";
import type { Agent, PassportIssue } from "@/lib/types";

import { CopyButton } from "./copy-button";

const STATUS_STYLE: Record<Agent["status"], string> = {
  active: "border-accent/30 bg-accent/10 text-accent",
  suspended: "border-seal/30 bg-seal/10 text-seal",
  revoked: "border-rose-500/30 bg-rose-500/10 text-breach",
};

export function AgentCard({ agent }: { agent: Agent }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"issue" | "revoke" | null>(null);
  const [passport, setPassport] = useState<PassportIssue | null>(null);
  const [error, setError] = useState<string | null>(null);

  const revoked = agent.status === "revoked" || agent.revoked_at !== null;

  async function onIssue() {
    if (busy) return;
    setBusy("issue");
    setError(null);
    try {
      setPassport(await issuePassport(agent.id));
    } catch (failure) {
      setError(
        failure instanceof ClientApiError
          ? failure.message
          : "The passport could not be issued.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function onRevoke() {
    if (busy) return;
    if (!window.confirm(`Revoke ${agent.name}? Existing tokens stop working immediately.`)) {
      return;
    }
    setBusy("revoke");
    setError(null);
    try {
      await revokeAgent(agent.id);
      setPassport(null);
      router.refresh();
    } catch (failure) {
      setError(
        failure instanceof ClientApiError
          ? failure.message
          : "The agent could not be revoked.",
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <article className="flex flex-col border border-rule bg-vault/70 p-5 transition-colors hover:border-rule/90">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-medium tracking-tight">
            {agent.name}
          </h3>
          <p className="mt-1 line-clamp-2 min-h-4 text-[11px] leading-relaxed text-muted">
            {agent.description ?? "No description"}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] ${STATUS_STYLE[agent.status]}`}
        >
          {agent.status}
        </span>
      </div>

      <div className="mt-4 flex items-center gap-2 border border-rule bg-ink/50 px-2.5 py-1.5">
        <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-accent">
          {agent.key_id}
        </code>
        <CopyButton value={agent.key_id} label="Key" />
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-px overflow-hidden border border-rule bg-rule/50">
        {[
          ["Per tx", formatMoney(agent.spend_limit_per_tx_minor, agent.currency)],
          ["Daily", formatMoney(agent.spend_limit_daily_minor, agent.currency)],
          ["Monthly", formatMoney(agent.spend_limit_monthly_minor, agent.currency)],
        ].map(([term, value]) => (
          <div key={term} className="bg-surface px-2.5 py-2">
            <dt className="font-mono text-[8px] uppercase tracking-[0.12em] text-muted/60">
              {term}
            </dt>
            <dd className="mt-0.5 truncate font-mono text-[11px]">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-3 flex flex-wrap gap-1">
        {agent.scopes.length === 0 ? (
          <span className="font-mono text-[10px] text-muted/50">no scopes</span>
        ) : (
          agent.scopes.map((scope) => (
            <span
              key={scope}
              className="border border-rule bg-ink/50 px-1.5 py-0.5 font-mono text-[9px] text-muted"
            >
              {scope}
            </span>
          ))
        )}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 font-mono text-[9px] uppercase tracking-[0.1em] text-muted/50">
        <span>{agent.requires_hitl ? "HITL required" : "Autonomous"}</span>
        <span className="truncate normal-case tracking-normal">
          {formatDateTime(agent.passport_issued_at)}
        </span>
      </div>

      {passport ? (
        <div className="mt-4 border border-signal/25 bg-signal/[0.05] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-accent">
              agent-passport+jwt
            </span>
            <CopyButton value={passport.token} label="Token" />
          </div>
          <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-all bg-ink/70 p-2 font-mono text-[9px] leading-relaxed text-muted">
            {passport.token}
          </pre>
          <p className="mt-2 font-mono text-[9px] text-muted/60">
            exp {formatDateTime(passport.expires_at)} · jti {passport.claims.jti}
          </p>
          <p className="mt-1 text-[10px] leading-relaxed text-muted/70">
            Pair this token with an RFC 9421 signature over the exact request.
            The bearer token alone is rejected by the gateway.
          </p>
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-3 border border-breach/30 bg-breach/10 px-2.5 py-1.5 text-[10px] leading-relaxed text-breach"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-4 flex gap-2 border-t border-line pt-4">
        <button
          type="button"
          onClick={onIssue}
          disabled={busy !== null || revoked}
          className="flex-1 border border-signal/30 bg-signal/10 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy === "issue" ? "Signing…" : "Issue passport"}
        </button>
        <button
          type="button"
          onClick={onRevoke}
          disabled={busy !== null || revoked}
          className="border border-rule bg-vault px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted transition-colors hover:border-breach/40 hover:text-breach disabled:cursor-not-allowed disabled:opacity-40"
        >
          {revoked ? "Revoked" : busy === "revoke" ? "Revoking…" : "Revoke"}
        </button>
      </div>
    </article>
  );
}
