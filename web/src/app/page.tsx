import {
  ArrowUpRight,
  Boxes,
  Cpu,
  Database,
  Fingerprint,
  KeyRound,
  Layers,
  Link2,
  Radio,
  Server,
  ShieldCheck,
  Terminal,
  Wallet,
  Workflow,
} from "lucide-react";
import Link from "next/link";

import { API_DOCS_URL, API_READY_URL } from "@/lib/config";

type Status = "ready" | "pending";

const services: { name: string; detail: string; status: Status }[] = [
  { name: "Next.js 15", detail: "App Router · Tailwind v4 · BFF proxy", status: "ready" },
  { name: "FastAPI", detail: "Python 3.13 · Pydantic v2 strict", status: "ready" },
  { name: "PostgreSQL 16", detail: "Treasury ledger · checkpoints · 127.0.0.1:5433", status: "ready" },
  { name: "Redis 7", detail: "Challenges · sessions · replay", status: "ready" },
  { name: "LangGraph", detail: "Durable state machine · HITL interrupts", status: "ready" },
  { name: "E2B", detail: "Firecracker microVM · metered execution", status: "ready" },
];

const SERVICE_ICON: Record<string, typeof Layers> = {
  "Next.js 15": Boxes,
  FastAPI: Server,
  "PostgreSQL 16": Database,
  "Redis 7": Radio,
  LangGraph: Workflow,
  E2B: Cpu,
};

const trust = [
  {
    term: "Passkeys",
    value: "WebAuthn",
    detail: "Phishing-resistant human login; only public keys persist.",
  },
  {
    term: "Passports",
    value: "Ed25519",
    detail: "agent-passport+jwt with kid, typ and 300s lifetime.",
  },
  {
    term: "Requests",
    value: "RFC 9421",
    detail: "Signature over method, path, query, authority and body digest.",
  },
  {
    term: "Envelope",
    value: "AES-256-GCM",
    detail: "Seeds wrapped under a KEK; nonce never reused, AAD-bound.",
  },
  {
    term: "Approvals",
    value: "HITL",
    detail: "LangGraph interrupt: the tool cannot run before a human says yes.",
  },
  {
    term: "Ledger",
    value: "Atomic",
    detail: "Authorise and debit in one transaction; the row is the truth.",
  },
];

const models = [
  { table: "users", purpose: "Human principals, WebAuthn handles" },
  { table: "webauthn_credentials", purpose: "Passkey public keys, counters" },
  { table: "agents", purpose: "ed25519 passports, scopes, spend ceilings" },
  { table: "policies", purpose: "Versioned authorization rules" },
  { table: "audit_logs", purpose: "Append-only intercepts + deductions" },
  { table: "workflow_sessions", purpose: "Thread index, ownership, status" },
  { table: "checkpoints", purpose: "LangGraph durable state" },
];

const phases = [
  { id: "01", label: "Scaffolding & database", state: "Shipped" },
  { id: "02", label: "Agent Passport identity layer", state: "Shipped" },
  { id: "03", label: "LangGraph orchestration & checkpoints", state: "Shipped" },
  { id: "04", label: "Sandboxed tools & treasury", state: "Shipped" },
  { id: "05", label: "System integration & observability", state: "Shipped" },
];

const chain = [
  { seq: "638", event: "gateway.intercept", hash: "5855b1c3", tone: "text-paper" },
  { seq: "639", event: "treasury.deduction", hash: "f99b7e46", tone: "text-signal" },
  { seq: "640", event: "gateway.intercept", hash: "e0148bc1", tone: "text-paper" },
  { seq: "641", event: "treasury.refund", hash: "7b3c9a02", tone: "text-signal" },
];

function Dot({ status }: { status: Status }) {
  return (
    <span className="relative flex size-1.5 shrink-0">
      {status === "ready" ? (
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-signal/50" />
      ) : null}
      <span
        className={`relative inline-flex size-1.5 rounded-full ${
          status === "ready" ? "bg-signal" : "bg-muted/40"
        }`}
      />
    </span>
  );
}

function SectionHeading({
  index,
  title,
  note,
  id,
}: {
  index: string;
  title: string;
  note: string;
  id: string;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-rule pb-2.5">
      <div className="flex items-baseline gap-3">
        <span className="font-mono text-[9px] tracking-[0.16em] text-signal/60 tnum">
          {index}
        </span>
        <h2
          id={id}
          className="scroll-mt-16 font-display text-2xl leading-none tracking-tight text-paper"
        >
          {title}
        </h2>
      </div>
      <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted/40">
        {note}
      </span>
    </div>
  );
}

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-14 px-5 py-8 sm:px-8 lg:gap-16 lg:py-12">
      <header className="flex flex-wrap items-center justify-between gap-5 border-b border-rule pb-5">
        <Link href="/" className="flex items-center gap-3">
          <span className="grid size-9 place-items-center border border-rule bg-vault font-mono text-sm text-signal">
            AP
          </span>
          <span className="leading-tight">
            <span className="block text-sm font-medium tracking-tight">
              AegisPass
            </span>
            <span className="block font-mono text-[9px] uppercase tracking-[0.2em] text-muted/60">
              Identity layer
            </span>
          </span>
        </Link>

        <nav className="hidden items-center gap-5 font-mono text-[9px] uppercase tracking-[0.16em] text-muted/60 md:flex">
          <a href="#runtime" className="transition-colors hover:text-paper">
            Runtime
          </a>
          <a href="#trust" className="transition-colors hover:text-paper">
            Trust
          </a>
          <a href="#data-model" className="transition-colors hover:text-paper">
            Data model
          </a>
          <a href="#roadmap" className="transition-colors hover:text-paper">
            Roadmap
          </a>
        </nav>

        <div className="flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.14em]">
          <a
            href={API_DOCS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden items-center gap-1.5 border border-rule bg-ink/40 px-2.5 py-1.5 text-muted/70 transition-colors hover:border-signal/30 hover:text-signal sm:flex"
          >
            API docs
            <ArrowUpRight aria-hidden className="size-3" strokeWidth={1.5} />
          </a>
          <Link
            href="/login"
            className="border border-signal/30 bg-signal/10 px-3 py-1.5 text-signal transition-colors hover:bg-signal/20"
          >
            Sign in
          </Link>
        </div>
      </header>

      <section className="grid gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
        <div>
          <p className="mb-5 font-mono text-[9px] uppercase tracking-[0.26em] text-signal/80">
            Identity / Gateway / Treasury / Orchestration
          </p>
          <h1 className="max-w-2xl font-display text-5xl leading-[0.94] tracking-[-0.02em] text-balance text-paper sm:text-6xl lg:text-[76px]">
            Money and identity for{" "}
            <em className="italic text-signal">autonomous</em> agents.
          </h1>
          <p className="mt-6 max-w-xl text-sm leading-relaxed text-muted/80 sm:text-[15px]">
            Agents carry cryptographic passports, spend against policy, run
            sandboxed code and leave a tamper-evident audit trail. Humans sign in
            with passkeys and approve the expensive steps; agents prove
            possession of an ed25519 key on every single request.
          </p>

          <div className="mt-8 flex flex-wrap gap-2 font-mono text-[10px] uppercase tracking-[0.12em]">
            <Link
              href="/register"
              className="flex items-center gap-2 border border-signal bg-signal px-4 py-2.5 font-medium text-ink transition-colors hover:bg-signal/90"
            >
              Create a passport
              <ArrowUpRight aria-hidden className="size-3.5" strokeWidth={2} />
            </Link>
            <Link
              href="/login"
              className="border border-rule bg-vault px-4 py-2.5 text-muted/80 transition-colors hover:border-signal/30 hover:text-paper"
            >
              Open control plane
            </Link>
            <a
              href={API_READY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 border border-rule bg-ink/40 px-4 py-2.5 text-muted/60 transition-colors hover:text-paper"
            >
              <span aria-hidden className="size-1.5 rounded-full bg-signal" />
              Check readiness
            </a>
          </div>

          <p className="mt-6 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[9px] uppercase tracking-[0.16em] text-muted/35">
            <span>Ed25519</span>
            <span aria-hidden>·</span>
            <span>RFC 9421</span>
            <span aria-hidden>·</span>
            <span>SHA-256 chain</span>
            <span aria-hidden>·</span>
            <span>AES-256-GCM</span>
          </p>
        </div>

        {/* --- passport specimen ------------------------------------------- */}
        <div className="relative border border-rule bg-vault/70 p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.03)]">
          <span aria-hidden className="absolute -left-px -top-px size-2 border-l border-t border-signal" />
          <span aria-hidden className="absolute -right-px -top-px size-2 border-r border-t border-signal" />
          <span aria-hidden className="absolute -bottom-px -left-px size-2 border-b border-l border-signal" />
          <span aria-hidden className="absolute -bottom-px -right-px size-2 border-b border-r border-signal" />

          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-mono text-[9px] uppercase tracking-[0.22em] text-muted/50">
                Specimen
              </p>
              <p className="mt-1.5 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-paper">
                <Fingerprint
                  aria-hidden
                  className="size-3.5 text-signal"
                  strokeWidth={1.5}
                />
                Agent passport
              </p>
            </div>
            <span className="flex items-center gap-1.5 border border-signal/25 bg-signal/5 px-2 py-1 font-mono text-[8px] uppercase tracking-[0.16em] text-signal">
              <span aria-hidden className="size-1 rounded-full bg-signal" />
              Verified
            </span>
          </div>

          <div className="mt-5 border border-rule bg-ink/60 p-4">
            <p className="font-mono text-[8px] uppercase tracking-[0.18em] text-muted/45">
              key_id
            </p>
            <p className="mt-1.5 truncate font-mono text-sm text-proof">
              ap_9f2c41ab7d05e6c8
            </p>
            <div className="mt-3 h-px bg-rule" />
            <dl className="mt-3 space-y-2">
              {[
                ["typ", "agent-passport+jwt"],
                ["alg", "EdDSA / Ed25519"],
                ["iss", "aegispass-api"],
                ["aud", "aegispass-gateway"],
                ["ttl", "300s"],
              ].map(([term, value]) => (
                <div
                  key={term}
                  className="flex items-baseline justify-between gap-4"
                >
                  <dt className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted/45">
                    {term}
                  </dt>
                  <dd className="truncate font-mono text-[10px] text-muted/80">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="mt-4">
            <p className="flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-[0.18em] text-muted/40">
              <KeyRound aria-hidden className="size-3" strokeWidth={1.5} />
              public key · sha-256
            </p>
            <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-[10px] tracking-[0.08em] text-muted/30">
              {[
                "9f2c 41ab 7d05 e6c8",
                "1b73 a0fe 52d9 8c14",
                "e8a1 3f60 b724 d5c9",
                "47bd 9e12 c8a3 60f5",
              ].map((row) => (
                <span key={row}>{row}</span>
              ))}
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between gap-3 border-t border-rule pt-3.5 font-mono text-[8px] uppercase tracking-[0.16em] text-muted/40">
            <span>RFC 9421 request signatures</span>
            <span className="text-signal/70">proof of possession</span>
          </div>
        </div>
      </section>

      {/* --- the chain ---------------------------------------------------- */}
      <section aria-labelledby="chain">
        <SectionHeading
          id="chain"
          index="01"
          title="The chain"
          note="illustrative sequence · newest last"
        />
        <div className="grid gap-px border border-rule bg-rule/60 sm:grid-cols-2 lg:grid-cols-4">
          {chain.map((link) => (
            <div key={link.seq} className="group relative bg-vault px-4 py-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] tracking-[0.16em] text-muted/40 tnum">
                  #{link.seq}
                </span>
                <Link2
                  aria-hidden
                  className="size-3 text-proof/40 transition-colors group-hover:text-proof"
                  strokeWidth={1.5}
                />
              </div>
              <p className="mt-2 font-mono text-[11px] text-proof">
                {link.hash}…
              </p>
              <p
                className={`mt-1 truncate font-mono text-[9px] uppercase tracking-[0.12em] ${link.tone}`}
              >
                {link.event}
              </p>
              <p className="mt-2 font-mono text-[8px] uppercase tracking-[0.16em] text-muted/30">
                {link.seq === "639" || link.seq === "641"
                  ? "usd 5.00 · balance moved"
                  : "policy evaluated · no movement"}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* --- runtime ------------------------------------------------------ */}
      <section aria-labelledby="runtime">
        <SectionHeading
          id="runtime"
          index="02"
          title="Runtime matrix"
          note="six services · one control plane"
        />
        <ul className="grid gap-px border border-rule bg-rule/60 sm:grid-cols-2 lg:grid-cols-3">
          {services.map((service) => {
            const Icon = SERVICE_ICON[service.name] ?? Layers;
            return (
              <li key={service.name} className="bg-vault px-5 py-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <Icon
                      aria-hidden
                      className="size-3.5 text-muted/35"
                      strokeWidth={1.5}
                    />
                    <span className="text-sm font-medium tracking-tight text-paper">
                      {service.name}
                    </span>
                  </span>
                  <Dot status={service.status} />
                </div>
                <p className="mt-2 font-mono text-[9px] leading-relaxed text-muted/45">
                  {service.detail}
                </p>
              </li>
            );
          })}
        </ul>
      </section>

      {/* --- trust -------------------------------------------------------- */}
      <section aria-labelledby="trust">
        <SectionHeading
          id="trust"
          index="03"
          title="Trust surface"
          note="what the gateway will accept"
        />
        <ul className="grid gap-px border border-rule bg-rule/60 sm:grid-cols-2 lg:grid-cols-3">
          {trust.map((item) => (
            <li key={item.term} className="bg-vault px-5 py-4">
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-mono text-[8px] uppercase tracking-[0.18em] text-muted/45">
                  {item.term}
                </p>
                <ShieldCheck
                  aria-hidden
                  className="size-3 text-signal/40"
                  strokeWidth={1.5}
                />
              </div>
              <p className="mt-1.5 font-mono text-sm text-signal">
                {item.value}
              </p>
              <p className="mt-2 text-[11px] leading-relaxed text-muted/55">
                {item.detail}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className="grid gap-10 lg:grid-cols-2">
        <div>
          <SectionHeading
            id="data-model"
            index="04"
            title="Data model"
            note="postgres 16 · seven tables"
          />
          <ul className="divide-y divide-rule/60 border border-rule bg-vault/60">
            {models.map((model) => (
              <li
                key={model.table}
                className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 transition-colors hover:bg-paper/[0.015]"
              >
                <code className="font-mono text-[11px] text-proof">
                  {model.table}
                </code>
                <span className="text-[10px] text-muted/50">
                  {model.purpose}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <SectionHeading
            id="roadmap"
            index="05"
            title="Roadmap"
            note="five phases · shipped"
          />
          <ol className="border border-rule bg-vault/60">
            {phases.map((phase, index) => (
              <li
                key={phase.id}
                className={`flex items-center gap-4 px-4 py-3 ${
                  index > 0 ? "border-t border-rule/60" : ""
                }`}
              >
                <span className="font-mono text-[9px] tracking-[0.14em] text-muted/35 tnum">
                  {phase.id}
                </span>
                <span className="flex-1 text-[12px] text-muted/80">
                  {phase.label}
                </span>
                <span className="flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-[0.16em] text-signal">
                  <span aria-hidden className="size-1 rounded-full bg-signal" />
                  {phase.state}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* --- boot --------------------------------------------------------- */}
      <section aria-labelledby="boot">
        <SectionHeading
          id="boot"
          index="06"
          title="Boot sequence"
          note="four commands · local stack"
        />
        <div className="border border-rule bg-ink/60">
          <div className="flex items-center gap-1.5 border-b border-rule px-3 py-2">
            <span aria-hidden className="size-1.5 rounded-full bg-breach/60" />
            <span aria-hidden className="size-1.5 rounded-full bg-seal/60" />
            <span aria-hidden className="size-1.5 rounded-full bg-signal/60" />
            <span className="ml-2 font-mono text-[8px] uppercase tracking-[0.18em] text-muted/35">
              zsh · aegispass
            </span>
            <Terminal
              aria-hidden
              className="ml-auto size-3 text-muted/30"
              strokeWidth={1.5}
            />
          </div>
          <pre className="overflow-x-auto p-4 font-mono text-[11px] leading-relaxed">
            <code>
              <span className="text-signal/60">$</span>{" "}
              <span className="text-paper">docker compose up -d</span>
              <span className="text-muted/35">{"          # postgres:5433, redis:6379"}</span>
              {"\n"}
              <span className="text-signal/60">$</span>{" "}
              <span className="text-paper">cd api &amp;&amp; uv run alembic upgrade head</span>
              {"\n"}
              <span className="text-signal/60">$</span>{" "}
              <span className="text-paper">uv run python -m app.server</span>
              <span className="text-muted/35">{"      # windows-safe event loop"}</span>
              {"\n"}
              <span className="text-signal/60">$</span>{" "}
              <span className="text-paper">cd web &amp;&amp; npm run dev</span>
              <span className="text-muted/35">{"            # http://localhost:3000"}</span>
            </code>
          </pre>
        </div>
        <p className="mt-3 font-mono text-[9px] leading-relaxed text-muted/35">
          Open the web app at http://localhost:3000 — passkeys are bound to that
          exact origin. The end-to-end demo lives in{" "}
          <code className="font-mono text-signal/70">
            api/scripts/simulate_agent_workflow.py
          </code>
          .
        </p>
      </section>

      <footer className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-5 font-mono text-[9px] uppercase tracking-[0.16em] text-muted/35">
        <span className="flex items-center gap-2">
          <Wallet aria-hidden className="size-3 text-signal/50" strokeWidth={1.5} />
          AegisPass · Phase 5
        </span>
        <span>Postgres 16 · Redis 7 · FastAPI · LangGraph · Next.js 15</span>
      </footer>
    </main>
  );
}
