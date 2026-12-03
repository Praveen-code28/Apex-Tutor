"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { issuePassport, revokeAgent } from "@/lib/agents-client";
import { ClientApiError } from "@/lib/client-http";
import { formatDateTime, formatMoney } from "@/lib/format";
import type { Agent, PassportIssue } from "@/lib/types";

import { CopyButton } from "./copy-button";

const STATUS_MARK: Record<Agent["status"], string> = {
  active: "border-ink bg-ink",
  suspended: "border-slate bg-transparent",
  revoked: "border-seal bg-seal",
};

const STATUS_TEXT: Record<Agent["status"], string> = {
  active: "text-ink",
  suspended: "text-slate",
  revoked: "text-seal",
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
    if (
      !window.confirm(
        `Revoke ${agent.name}? Existing tokens stop working immediately.`,
      )
    ) {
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
    <article className="flex min-w-0 flex-col border border-rule bg-chalk p-5">
      <div className="flex items-start justify-between gap-3 border-b border-rule pb-3">
        <div className="min-w-0">
          <h3 className="truncate type-subhead text-ink">{agent.name}</h3>
          <p className="mt-1 line-clamp-2 min-h-4 type-small leading-relaxed text-slate">
            {agent.description ?? "No description"}
          </p>
        </div>
        <span
          className={`flex shrink-0 items-center gap-1.5 type-small ${STATUS_TEXT[agent.status]}`}
        >
          <span
            aria-hidden
            className={`size-1.5 border ${STATUS_MARK[agent.status]}`}
          />
          {agent.status}
        </span>
      </div>

      <div className="mt-3 flex items-center gap-2 border border-rule bg-ink/5 px-2.5 py-1.5">
        <code
          className="min-w-0 flex-1 break-all type-ui text-press"
          title={agent.key_id}
        >
          {agent.key_id}
        </code>
        <CopyButton value={agent.key_id} label="Key" className="shrink-0" />
      </div>

      <dl className="mt-3 divide-y divide-rule border-y border-rule">
        {[
          ["Per tx", formatMoney(agent.spend_limit_per_tx_minor, agent.currency)],
          ["Daily", formatMoney(agent.spend_limit_daily_minor, agent.currency)],
          [
            "Monthly",
            formatMoney(agent.spend_limit_monthly_minor, agent.currency),
          ],
        ].map(([term, value]) => (
          <div
            key={term}
            className="flex items-baseline justify-between gap-3 py-1.5"
          >
            <dt className="type-small text-slate">{term}</dt>
            <dd className="nums type-small text-ink">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-3 flex flex-wrap gap-1">
        {agent.scopes.length === 0 ? (
          <span className="type-small text-slate">No scopes</span>
        ) : (
          agent.scopes.map((scope) => (
            <span
              key={scope}
              className="border border-rule px-1.5 py-0.5 type-small text-slate"
            >
              {scope}
            </span>
          ))
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 type-small text-slate">
        <span>{agent.requires_hitl ? "Approval required" : "Autonomous"}</span>
        <span className="nums truncate">
          {formatDateTime(agent.passport_issued_at)}
        </span>
      </div>

      {passport ? (
        <div className="mt-4 border border-rule bg-ink/5 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="type-small text-ink">agent-passport+jwt</span>
            <CopyButton value={passport.token} label="Token" />
          </div>
          <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-all type-small leading-relaxed text-slate">
            {passport.token}
          </pre>
          <p className="nums mt-2 break-all type-small text-slate">
            exp {formatDateTime(passport.expires_at)} · jti{" "}
            {passport.claims.jti}
          </p>
          <p className="mt-1 type-small leading-relaxed text-slate">
            Pair this token with an RFC 9421 signature over the exact request.
            The bearer token alone is rejected by the gateway.
          </p>
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-3 border border-seal px-2.5 py-1.5 type-small leading-relaxed text-seal"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-4 flex gap-2 border-t border-rule pt-4">
        <button
          type="button"
          onClick={onIssue}
          disabled={busy !== null || revoked}
          className="btn btn-primary flex-1"
        >
          {busy === "issue" ? "Signing" : "Issue passport"}
        </button>
        <button
          type="button"
          onClick={onRevoke}
          disabled={busy !== null || revoked}
          className="btn btn-quiet"
        >
          {revoked ? "Revoked" : busy === "revoke" ? "Revoking" : "Revoke"}
        </button>
      </div>
    </article>
  );
}
