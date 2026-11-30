import {
  ArrowUpRight,
  Fingerprint,
  KeyRound,
  Layers,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AgentCard } from "@/components/agent-card";
import { AuditLedgerLog } from "@/components/audit-ledger-log";
import { CreateAgentForm } from "@/components/create-agent-form";
import { LiveWorkflowGraph } from "@/components/live-workflow-graph";
import { LogoutButton } from "@/components/logout-button";
import { TreasuryMonitor } from "@/components/treasury-monitor";
import { API_DOCS_URL } from "@/lib/config";
import { formatDateTime } from "@/lib/format";
import { serverApi } from "@/lib/server-api";
import type { AgentList, MeResponse } from "@/lib/types";

export const metadata: Metadata = {
  title: "Control plane · AegisPass",
  description: "Manage agent passports, scopes and spend ceilings.",
};

function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] || displayName;
}

const SECTIONS = [
  { label: "Treasury", href: "#treasury-heading" },
  { label: "Workflow", href: "#workflow-heading" },
  { label: "Ledger", href: "#ledger-heading" },
] as const;

export default async function DashboardPage() {
  const me = await serverApi<MeResponse>("/api/v1/auth/me");
  if (!me) redirect("/login");

  const agents = await serverApi<AgentList>("/api/v1/agents?limit=100");
  const items = agents?.items ?? [];
  const total = agents?.page.total ?? items.length;
  const active = items.filter((agent) => agent.status === "active").length;
  const distinctScopes = new Set(items.flatMap((agent) => agent.scopes)).size;
  const hitl = items.filter((agent) => agent.requires_hitl).length;

  const gauges = [
    {
      term: "Agents",
      value: String(total),
      note: "passports minted",
      icon: Fingerprint,
      tone: "bg-paper/20",
    },
    {
      term: "Active",
      value: String(active),
      note: "ready to transact",
      icon: ShieldCheck,
      tone: "bg-signal",
    },
    {
      term: "Distinct scopes",
      value: String(distinctScopes),
      note: "granted authorities",
      icon: Layers,
      tone: "bg-proof",
    },
    {
      term: "HITL-bound",
      value: String(hitl),
      note: "human-gated agents",
      icon: KeyRound,
      tone: "bg-seal",
    },
  ];

  return (
    <main className="mx-auto flex w-full max-w-[1256px] flex-1 flex-col gap-9 px-5 py-7 sm:px-8 lg:py-9 lg:pl-[76px]">
      <header className="flex flex-wrap items-end justify-between gap-5 border-b border-rule pb-6">
        <div className="min-w-0">
          <p className="font-mono text-[9px] uppercase tracking-[0.24em] text-signal/80">
            Owner console / 05
          </p>
          <h1 className="mt-2 font-display text-4xl leading-none tracking-[-0.01em] text-paper sm:text-5xl">
            Welcome back,{" "}
            <span className="italic text-signal">
              {firstName(me.user.display_name)}
            </span>
            .
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted/80">
            Every agent below holds an ed25519 keypair. Private seeds are wrapped
            with AES-256-GCM; the gateway accepts a call only when a passport JWT
            and an RFC 9421 signature agree on the same key.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={API_DOCS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden h-8 items-center gap-1.5 border border-rule bg-ink/40 px-2.5 font-mono text-[9px] uppercase tracking-[0.14em] text-muted/70 transition-colors hover:border-signal/30 hover:text-signal sm:flex"
          >
            API docs
            <ArrowUpRight aria-hidden className="size-3" strokeWidth={1.5} />
          </a>
          <span className="flex h-8 max-w-[230px] items-center gap-1.5 border border-rule bg-vault px-2.5 font-mono text-[9px] text-muted/70">
            <span aria-hidden className="size-1 rounded-full bg-signal" />
            <span className="truncate">{me.user.email}</span>
          </span>
          <LogoutButton />
        </div>
      </header>

      <section aria-labelledby="gauges-heading">
        <h2 id="gauges-heading" className="sr-only">
          Control plane totals
        </h2>
        <dl className="grid grid-cols-2 gap-px border border-rule bg-rule/60 sm:grid-cols-4">
          {gauges.map((gauge) => {
            const Icon = gauge.icon;
            return (
              <div key={gauge.term} className="relative bg-vault px-4 py-3.5">
                <span
                  aria-hidden
                  className={`absolute inset-x-0 top-0 h-px ${gauge.tone}`}
                />
                <div className="flex items-center justify-between gap-2">
                  <dt className="font-mono text-[8px] uppercase tracking-[0.18em] text-muted/45">
                    {gauge.term}
                  </dt>
                  <Icon
                    aria-hidden
                    className="size-3.5 text-muted/25"
                    strokeWidth={1.5}
                  />
                </div>
                <dd className="mt-2 font-mono text-3xl leading-none text-paper tnum">
                  {gauge.value}
                </dd>
                <p className="mt-1.5 font-mono text-[8px] uppercase tracking-[0.14em] text-muted/30">
                  {gauge.note}
                </p>
              </div>
            );
          })}
        </dl>
      </section>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_350px] lg:items-start">
        <section aria-labelledby="agents-heading" className="min-w-0">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Fingerprint
                aria-hidden
                className="size-4 text-signal/70"
                strokeWidth={1.5}
              />
              <h2
                id="agents-heading"
                className="scroll-mt-24 font-mono text-[11px] uppercase tracking-[0.18em] text-paper"
              >
                Agent passports
              </h2>
            </div>
            <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted/40 tnum">
              {items.length} shown · {total} total
            </span>
          </div>

          {items.length === 0 ? (
            <div className="border border-dashed border-rule bg-vault/40 px-6 py-16 text-center">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-signal">
                No agents yet
              </p>
              <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-muted">
                Mint your first agent to generate an ed25519 passport, grant it
                scopes, and set treasury ceilings. The private key is created
                server-side and never leaves the encrypted envelope.
              </p>
              <p className="mt-5 font-mono text-[9px] uppercase tracking-[0.16em] text-muted/40">
                Use the form on the right →
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {items.map((agent) => (
                <AgentCard key={agent.id} agent={agent} />
              ))}
            </div>
          )}
        </section>

        <aside className="space-y-4 lg:sticky lg:top-12">
          <div className="border border-rule bg-vault/70 p-5">
            <div className="flex items-center gap-2.5">
              <Terminal
                aria-hidden
                className="size-4 text-signal/70"
                strokeWidth={1.5}
              />
              <h2 className="font-mono text-[11px] uppercase tracking-[0.18em] text-paper">
                Mint an agent
              </h2>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-muted/70">
              Creates the keypair, wraps the seed, and writes an
              <code className="mx-1 font-mono text-signal/80">agent.created</code>
              audit entry.
            </p>
            <div className="mt-5">
              <CreateAgentForm />
            </div>
          </div>

          <div className="border border-rule bg-vault/50 p-5">
            <h3 className="font-mono text-[9px] uppercase tracking-[0.18em] text-muted/50">
              Session
            </h3>
            <dl className="mt-3 space-y-2 font-mono text-[10px]">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-muted/45">Passkeys</dt>
                <dd className="text-paper tnum">{me.credential_count}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-muted/45">Last login</dt>
                <dd className="truncate text-muted/80 tnum">
                  {formatDateTime(me.user.last_login_at, "never")}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-muted/45">Member since</dt>
                <dd className="truncate text-muted/80 tnum">
                  {formatDateTime(me.user.created_at)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-muted/45">Cookie</dt>
                <dd className="text-proof/80">HttpOnly · SameSite=Lax</dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>

      <section aria-labelledby="observability-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-rule pb-3">
          <div>
            <p className="font-mono text-[9px] uppercase tracking-[0.22em] text-muted/45">
              Telemetry / Runtime
            </p>
            <h2
              id="observability-heading"
              className="mt-1 font-display text-2xl leading-none tracking-tight text-paper"
            >
              Runtime observability
            </h2>
          </div>
          <nav aria-label="Observability sections" className="flex flex-wrap gap-1.5">
            {SECTIONS.map((section) => (
              <a
                key={section.href}
                href={section.href}
                className="border border-rule bg-ink/40 px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.14em] text-muted/60 transition-colors hover:border-signal/30 hover:text-signal"
              >
                {section.label}
              </a>
            ))}
          </nav>
        </div>

        <div className="space-y-4">
          <TreasuryMonitor initialAgents={items} />
          <LiveWorkflowGraph agents={items} />
          <AuditLedgerLog />
        </div>
      </section>

      <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-5 font-mono text-[9px] uppercase tracking-[0.16em] text-muted/35">
        <span>AegisPass · Phase 5</span>
        <span>
          WebAuthn · Ed25519 · RFC 9421 · AES-256-GCM · LangGraph · E2B
        </span>
      </footer>
    </main>
  );
}
