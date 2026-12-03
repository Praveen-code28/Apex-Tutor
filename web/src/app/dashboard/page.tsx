import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AgentCard } from "@/components/agent-card";
import { CreateAgentForm } from "@/components/create-agent-form";
import { DemoConsole } from "@/components/demo-console";
import { LogoutButton } from "@/components/logout-button";
import { SystemStatus } from "@/components/system-status";
import { API_DOCS_URL } from "@/lib/config";
import { formatDateTime } from "@/lib/format";
import { serverApi } from "@/lib/server-api";
import type { AgentList, MeResponse } from "@/lib/types";

export const metadata: Metadata = {
  title: "Approval desk · AegisPass",
  description:
    "Approve treasury debits, read the audit ledger, and manage Agent Passports.",
};

function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] || displayName;
}

const SECTIONS = [
  { label: "Approval desk", href: "#approval" },
  { label: "Agent Passports", href: "#agents" },
  { label: "Mint", href: "#mint" },
  { label: "Session", href: "#session" },
] as const;

export default async function DashboardPage() {
  const me = await serverApi<MeResponse>("/api/v1/auth/me");
  if (!me) redirect("/login");

  const agents = await serverApi<AgentList>("/api/v1/agents?limit=100");
  const items = agents?.items ?? [];
  const total = agents?.page.total ?? items.length;
  const owner = firstName(me.user.display_name);

  return (
    <main id="main" className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col px-5 pb-10 pt-4 sm:px-8">
      <header className="border-b border-rule pb-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Link
              href="/"
              className="tap type-small text-slate transition-colors hover:text-ink"
            >
              AegisPass
            </Link>
            <h1 className="type-section mt-0.5 text-ink">Approval desk</h1>
          </div>

          <div className="flex min-w-0 flex-col items-start gap-1.5 sm:items-end">
            <SystemStatus />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="hidden max-w-[240px] truncate type-small text-slate sm:inline">
                {me.user.email}
              </span>
              <a
                href={API_DOCS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="tap type-small text-press underline-offset-4 hover:underline"
              >
                API docs
              </a>
              <LogoutButton />
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="type-small text-slate">
            Signed in as <span className="text-ink">{owner}</span>. Approve or
            reject a debit, then read what the ledger recorded.
          </p>
          <nav aria-label="Dashboard sections" className="flex flex-wrap gap-x-4 gap-y-1">
            {SECTIONS.map((section) => (
              <a
                key={section.href}
                href={section.href}
                className="tap type-small text-press underline-offset-4 hover:underline"
              >
                {section.label}
              </a>
            ))}
          </nav>
        </div>
      </header>

      <div id="approval" className="scroll-mt-16">
        <DemoConsole agents={items} ownerFirstName={owner} />
      </div>

      <section
        id="agents"
        aria-labelledby="agents-heading"
        className="section-rule mt-10 scroll-mt-16 pt-6"
      >
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-rule pb-2">
          <div>
            <p className="type-small text-slate">Agent management</p>
            <h2 id="agents-heading" className="type-section text-ink">
              Agent Passports
            </h2>
          </div>
          <span className="nums type-small text-slate">
            {items.length} shown, {total} total
          </span>
        </div>

        <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_350px] lg:items-start">
          <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-6">
            <div className="order-1 min-w-0">
              {items.length === 0 ? (
                <div className="border border-dashed border-rule panel-inner text-center">
                  <p className="type-ui font-medium text-ink">No agents yet</p>
                  <p className="mx-auto mt-2 max-w-sm type-small text-slate">
                    Mint your first Agent Passport to generate an ed25519
                    keypair, record its scopes, and set treasury ceilings. The
                    private seed is wrapped server-side and never leaves the
                    encrypted envelope.
                  </p>
                  <p className="mt-4 type-small text-slate">
                    Use the form on the right.
                  </p>
                </div>
              ) : (
                <div
                  className={`grid gap-4 ${
                    items.length > 1 ? "sm:grid-cols-2" : ""
                  }`}
                >
                  {items.map((agent) => (
                    <AgentCard key={agent.id} agent={agent} />
                  ))}
                </div>
              )}
            </div>

            <div
              id="session"
              className="order-3 panel-wash scroll-mt-16"
            >
              <div className="panel-inner">
                <h3 className="type-ui font-medium text-ink">Session</h3>
                <dl className="mt-3 grid gap-x-8 sm:grid-cols-2">
                  <div className="flex items-baseline justify-between gap-3 border-b border-rule py-2">
                    <dt className="type-small text-slate">Passkeys</dt>
                    <dd className="nums type-small text-ink">
                      {me.credential_count}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 border-b border-rule py-2">
                    <dt className="type-small text-slate">Last login</dt>
                    <dd className="nums truncate text-right type-small text-ink">
                      {formatDateTime(me.user.last_login_at, "never")}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 border-b border-rule py-2">
                    <dt className="type-small text-slate">Member since</dt>
                    <dd className="nums truncate text-right type-small text-ink">
                      {formatDateTime(me.user.created_at)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 border-b border-rule py-2">
                    <dt className="type-small text-slate">Cookie</dt>
                    <dd className="type-small text-ink">
                      HttpOnly, SameSite=Lax
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>

          <aside className="order-2">
            <div id="mint" className="panel scroll-mt-16">
              <div className="panel-inner">
                <h3 className="type-ui font-medium text-ink">
                  Mint an Agent Passport
                </h3>
                <p className="mt-1 type-small text-slate">
                  Creates the keypair, wraps the seed, and writes an{" "}
                  <span className="text-ink">agent.created</span> audit entry.
                </p>
                <div className="mt-4">
                  <CreateAgentForm />
                </div>
              </div>
            </div>
          </aside>
        </div>
      </section>

      <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-8 type-small text-slate">
        <span>AegisPass</span>
        <span>
          WebAuthn, Ed25519, RFC 9421, AES-256-GCM, LangGraph, E2B
        </span>
      </footer>
    </main>
  );
}
