import Link from "next/link";

import { API_DOCS_URL, API_READY_URL } from "@/lib/config";

const SPECIMEN: [string, string][] = [
  ["typ", "agent-passport+jwt"],
  ["alg", "EdDSA / Ed25519"],
  ["iss", "aegispass-api"],
  ["aud", "aegispass-gateway"],
  ["ttl", "300s"],
];

const STEPS = [
  {
    term: "Request",
    body: "The agent presents its Agent Passport and signs the exact method, path, query, and body digest.",
  },
  {
    term: "Decision",
    body: "Policy and treasury limits decide whether the tool may run and what the call may spend.",
  },
  {
    term: "Approval",
    body: "When policy requires it, the workflow stops. A human approves or rejects the debit before anything executes.",
  },
  {
    term: "Execution",
    body: "The debit is written before the E2B sandbox starts. The result and the amount stay in the ledger.",
  },
] as const;

const LEDGER_FACTS = [
  {
    term: "Debit first",
    body: "The treasury writes the deduction before the sandbox starts. An approval is a recorded transaction, not a promise.",
  },
  {
    term: "Atomic writes",
    body: "The balance change and the audit row are written in one transaction. A debit cannot land without its record.",
  },
  {
    term: "Append-only by trigger",
    body: "The audit table rejects UPDATE and DELETE with a PostgreSQL trigger. Entries are not edited after the fact.",
  },
  {
    term: "Hash-chained rows",
    body: "Each entry carries entry_hash and prev_hash. A rewritten row would break the chain that follows it.",
  },
  {
    term: "Scopes are recorded, not route-gated",
    body: "Agent Passports record scopes. The gateway verifies the passport and the RFC 9421 signature; it does not consult a per-route scope gate.",
  },
  {
    term: "Owner-scoped reads",
    body: "The audit API returns only the entries that belong to the signed-in owner.",
  },
] as const;

const RUNTIME = [
  {
    name: "Next.js 15",
    detail: "App Router and a server-side proxy for the control plane.",
  },
  {
    name: "FastAPI",
    detail: "Pydantic v2 request and response models.",
  },
  {
    name: "PostgreSQL 16",
    detail: "Treasury ledger, audit chain, and workflow checkpoints.",
  },
  {
    name: "Redis 7",
    detail: "Passkey challenges, sessions, and replay guards.",
  },
  {
    name: "LangGraph",
    detail: "Durable workflow state with human-in-the-loop interrupts.",
  },
  {
    name: "E2B",
    detail: "Firecracker microVMs for metered code execution.",
  },
] as const;

export default function Home() {
  return (
    <main id="main" className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col px-5 pb-10 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-rule py-4">
        <Link href="/" className="tap min-w-0 flex-col items-start">
          <span className="block type-ui font-medium tracking-tight text-ink">
            AegisPass
          </span>
          <span className="block type-small text-slate">
            Agent Passport and treasury
          </span>
        </Link>

        <nav
          aria-label="Page sections"
          className="hidden items-center gap-5 type-small text-slate md:flex"
        >
          <a href="#order" className="tap transition-colors hover:text-ink">
            How it works
          </a>
          <a href="#ledger" className="tap transition-colors hover:text-ink">
            Ledger
          </a>
          <a href="#runtime" className="tap transition-colors hover:text-ink">
            Runtime
          </a>
        </nav>

        <div className="flex items-center gap-3 type-small">
          <a
            href={API_DOCS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="tap hidden text-slate transition-colors hover:text-ink sm:inline"
          >
            API docs
          </a>
          <Link
            href="/login"
            className="tap border border-rule px-3 py-1.5 text-ink transition-colors hover:border-slate"
          >
            Sign in
          </Link>
        </div>
      </header>

      <section className="grid gap-10 border-b border-rule py-10 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:gap-14 lg:py-14">
        <div>
          <p className="type-small text-slate">
            Passkey sign-in, Agent Passports, treasury control
          </p>
          <h1 className="type-display mt-3 max-w-[15ch] text-balance text-ink">
            Identity and money for autonomous agents.
          </h1>
          <p className="mt-5 max-w-[52ch] type-body text-ink">
            Agents carry cryptographic Agent Passports, spend against policy,
            and run code in a sandbox. Humans sign in with passkeys and approve
            the expensive steps. The debit is written before the sandbox starts.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link href="/login" className="btn btn-primary">
              Open the control plane
            </Link>
            <Link href="/register" className="btn btn-quiet">
              Create an account
            </Link>
          </div>

          <p className="mt-5 flex flex-wrap divide-x divide-rule type-small text-slate">
            <span className="px-3 first:pl-0 last:pr-0">WebAuthn passkeys</span>
            <span className="px-3 first:pl-0 last:pr-0">
              Ed25519 Agent Passports
            </span>
            <span className="px-3 first:pl-0 last:pr-0">
              Postgres audit ledger
            </span>
          </p>
        </div>

        <div className="panel">
          <div className="panel-inner border-b border-rule pb-3">
            <p className="type-small text-slate">Specimen</p>
            <h2 className="type-subhead mt-0.5 text-ink">Agent Passport</h2>
            <span className="type-small text-seal">Contract values</span>
          </div>

          <dl className="panel-inner divide-y divide-rule border-y border-rule pt-4">
            {SPECIMEN.map(([term, value]) => (
              <div
                key={term}
                className="flex items-baseline justify-between gap-4 py-2"
              >
                <dt className="type-small text-slate">{term}</dt>
                <dd className="type-small text-ink">{value}</dd>
              </div>
            ))}
          </dl>

          <div className="panel-inner border-t border-rule pt-3">
            <p className="type-small text-slate">key_id</p>
            <p className="mt-0.5 type-ui text-press">
              Assigned when the passport is issued
            </p>
          </div>

          <div className="panel-inner border-t border-rule pt-3">
            <p className="type-small leading-relaxed text-slate">
              The public key is stored with the agent record. The private seed
              is wrapped with AES-256-GCM and never leaves the server envelope.
            </p>
          </div>

          <p className="panel-inner border-t border-rule pt-3 type-small text-slate">
            A passport is a short-lived token. It authorises a call only when
            paired with an ed25519 signature over the exact request.
          </p>
        </div>
      </section>

      <section aria-label="The proof chain" className="pt-8 pb-2">
        <svg
          aria-hidden="true"
          viewBox="0 0 1000 12"
          preserveAspectRatio="none"
          className="h-3 w-full"
        >
          <path
            d="M0 6 H1000"
            pathLength={1}
            fill="none"
            stroke="var(--seal)"
            strokeWidth="1.5"
            className="thread-line"
          />
        </svg>
        <p className="mt-2 type-small text-slate">
          The passport identifies the agent. The signature proves the request.
          The ledger records the debit.
        </p>
      </section>

      <section
        id="order"
        aria-labelledby="order-heading"
        className="section-rule mt-8 scroll-mt-16 pt-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule pb-2">
          <h2 id="order-heading" className="type-section text-ink">
            The order of operations
          </h2>
          <span className="type-small text-slate">
            Four steps, one recorded debit
          </span>
        </div>

        <ol className="grid gap-px border border-rule bg-rule sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => (
            <li key={step.term} className="bg-chalk p-5">
              <span className="nums type-small text-seal">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3 className="type-subhead mt-2 text-ink">{step.term}</h3>
              <p className="mt-2 type-small leading-relaxed text-slate">
                {step.body}
              </p>
            </li>
          ))}
        </ol>
      </section>

      <section
        id="ledger"
        aria-labelledby="ledger-heading"
        className="section-rule mt-12 scroll-mt-16 pt-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule pb-2">
          <h2 id="ledger-heading" className="type-section text-ink">
            What the ledger can prove
          </h2>
          <span className="type-small text-slate">
            Read the record, not the claim
          </span>
        </div>

        <dl className="mt-4 grid gap-px border border-rule bg-rule sm:grid-cols-2 lg:grid-cols-3">
          {LEDGER_FACTS.map((fact) => (
            <div key={fact.term} className="bg-chalk p-5">
              <dt className="type-ui font-medium text-ink">{fact.term}</dt>
              <dd className="mt-2 type-small leading-relaxed text-slate">
                {fact.body}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section
        id="runtime"
        aria-labelledby="runtime-heading"
        className="section-rule mt-12 scroll-mt-16 pt-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule pb-2">
          <h2 id="runtime-heading" className="type-section text-ink">
            The local stack
          </h2>
          <a
            href={API_READY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="tap type-small text-press underline-offset-4 hover:underline"
          >
            Check API readiness
          </a>
        </div>

        <dl className="mt-4 grid gap-px border border-rule bg-rule sm:grid-cols-2 lg:grid-cols-3">
          {RUNTIME.map((item) => (
            <div key={item.name} className="bg-chalk p-5">
              <dt className="type-ui font-medium text-ink">{item.name}</dt>
              <dd className="mt-1.5 type-small leading-relaxed text-slate">
                {item.detail}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="section-rule mt-12 pt-6">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <h2 className="type-section text-ink">Open the control plane.</h2>
            <p className="mt-2 max-w-[52ch] type-small leading-relaxed text-slate">
              Enrol a passkey, mint an Agent Passport, and watch the debit move
              through the ledger. Passkeys are bound to the origin that serves
              the app.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/login" className="btn btn-primary">
              Open the control plane
            </Link>
            <Link href="/register" className="btn btn-quiet">
              Create an account
            </Link>
          </div>
        </div>
      </section>

      <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-8 type-small text-slate">
        <span>AegisPass</span>
        <span>WebAuthn, Ed25519, RFC 9421, AES-256-GCM, LangGraph, E2B</span>
      </footer>
    </main>
  );
}
