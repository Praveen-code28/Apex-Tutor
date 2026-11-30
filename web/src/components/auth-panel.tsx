import { ArrowUpRight, Fingerprint, KeyRound, ShieldCheck } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { API_DOCS_URL } from "@/lib/config";

type Mode = "login" | "register";

const HEADINGS: Record<Mode, { eyebrow: string; title: string; blurb: string }> =
  {
    login: {
      eyebrow: "Human principal",
      title: "Sign in to the control plane",
      blurb:
        "Authenticate with the passkey enrolled for your account. Sessions are revocable server-side and expire in eight hours.",
    },
    register: {
      eyebrow: "Enrolment",
      title: "Mint your operator passport",
      blurb:
        "One ceremony creates the human principal and binds a passkey to it. The account is only written after the authenticator proves possession.",
    },
  };

const SPECIMEN_ROWS: [string, string][] = [
  ["typ", "agent-passport+jwt"],
  ["alg", "EdDSA / Ed25519"],
  ["iss", "aegispass-api"],
  ["aud", "aegispass-gateway"],
  ["ttl", "300s"],
];

function FingerprintGrid() {
  const rows = [
    "9f2c 41ab 7d05 e6c8",
    "1b73 a0fe 52d9 8c14",
    "e8a1 3f60 b724 d5c9",
    "47bd 9e12 c8a3 60f5",
  ];
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-[10px] tracking-[0.08em] text-muted/30">
      {rows.map((row) => (
        <span key={row}>{row}</span>
      ))}
    </div>
  );
}

export function AuthPanel({
  mode,
  children,
}: {
  mode: Mode;
  children: ReactNode;
}) {
  const heading = HEADINGS[mode];

  return (
    <main className="relative flex min-h-[calc(100dvh-2rem)] flex-col overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[820px] -translate-x-1/2 rounded-full bg-signal/[0.05] blur-[120px]"
      />

      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between gap-6 px-5 py-6 sm:px-8">
        <Link href="/" className="group flex items-center gap-3">
          <span className="grid size-9 place-items-center border border-rule bg-vault font-mono text-sm text-signal transition-colors group-hover:border-signal/40">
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

        <nav className="flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.16em]">
          <Link
            href="/"
            className="border border-rule bg-vault px-3 py-1.5 text-muted/70 transition-colors hover:text-paper"
          >
            Overview
          </Link>
          <a
            href={API_DOCS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden items-center gap-1.5 border border-rule bg-vault px-3 py-1.5 text-muted/70 transition-colors hover:text-paper sm:flex"
          >
            API docs
            <ArrowUpRight aria-hidden className="size-3" strokeWidth={1.5} />
          </a>
        </nav>
      </header>

      <div className="relative z-10 mx-auto grid w-full max-w-6xl flex-1 items-center gap-12 px-5 py-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.92fr)] lg:gap-16 lg:py-12">
        <section className="w-full max-w-md">
          <p className="font-mono text-[9px] uppercase tracking-[0.24em] text-signal/80">
            {heading.eyebrow}
          </p>
          <h1 className="mt-3 max-w-md font-display text-4xl leading-[0.98] tracking-[-0.01em] text-balance text-paper sm:text-[44px]">
            {heading.title}
          </h1>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted/75">
            {heading.blurb}
          </p>

          <div className="mt-8 border border-rule bg-vault/70 p-6 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.03)] sm:p-7">
            {children}
          </div>
        </section>

        <aside className="hidden lg:block" aria-hidden="true">
          <div className="relative border border-rule bg-vault/60 p-6 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]">
            <span className="absolute -left-px -top-px size-2 border-l border-t border-signal" />
            <span className="absolute -right-px -top-px size-2 border-r border-t border-signal" />
            <span className="absolute -bottom-px -left-px size-2 border-b border-l border-signal" />
            <span className="absolute -bottom-px -right-px size-2 border-b border-r border-signal" />

            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-[9px] uppercase tracking-[0.22em] text-muted/50">
                  Specimen
                </p>
                <p className="mt-1.5 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-paper">
                  <Fingerprint
                    className="size-3.5 text-signal"
                    strokeWidth={1.5}
                  />
                  Agent Passport
                </p>
              </div>
              <span className="flex items-center gap-1.5 border border-signal/25 bg-signal/5 px-2.5 py-1 font-mono text-[8px] uppercase tracking-[0.16em] text-signal">
                <span className="size-1 rounded-full bg-signal" />
                Verified
              </span>
            </div>

            <div className="mt-6 border border-rule bg-ink/60 p-4">
              <p className="font-mono text-[8px] uppercase tracking-[0.18em] text-muted/45">
                key_id
              </p>
              <p className="mt-1.5 truncate font-mono text-sm text-proof">
                ap_9f2c41ab7d05e6c8
              </p>
              <div className="mt-3 h-px bg-rule" />
              <dl className="mt-3 space-y-2">
                {SPECIMEN_ROWS.map(([term, value]) => (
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
                <KeyRound className="size-3" strokeWidth={1.5} />
                public key · sha-256
              </p>
              <div className="mt-2">
                <FingerprintGrid />
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between gap-3 border-t border-rule pt-4 font-mono text-[8px] uppercase tracking-[0.16em] text-muted/40">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="size-3 text-signal/50" strokeWidth={1.5} />
                RFC 9421 request signatures
              </span>
              <span className="text-signal/70">proof of possession</span>
            </div>
          </div>

          <p className="mt-5 max-w-sm font-mono text-[9px] leading-relaxed tracking-[0.04em] text-muted/35">
            A passport is a short-lived bearer token. It only authorises a call
            when paired with an ed25519 signature over the exact method, path,
            query, and body digest.
          </p>
        </aside>
      </div>

      <footer className="relative z-10 mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-5 pb-6 font-mono text-[9px] uppercase tracking-[0.16em] text-muted/30 sm:px-8">
        <span>AegisPass · Phase 5</span>
        <span>WebAuthn · Ed25519 · RFC 9421</span>
      </footer>
    </main>
  );
}
