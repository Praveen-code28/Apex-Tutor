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
      title: "Create your operator account",
      blurb:
        "One ceremony creates the human principal and binds a passkey to it. The account is written only after the authenticator proves possession.",
    },
  };

const SPECIMEN_ROWS: [string, string][] = [
  ["typ", "agent-passport+jwt"],
  ["alg", "EdDSA / Ed25519"],
  ["iss", "aegispass-api"],
  ["aud", "aegispass-gateway"],
  ["ttl", "300s"],
];

export function AuthPanel({
  mode,
  children,
}: {
  mode: Mode;
  children: ReactNode;
}) {
  const heading = HEADINGS[mode];

  return (
    <main id="main" className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-[1120px] flex-wrap items-center justify-between gap-4 border-b border-rule px-5 py-4 sm:px-8">
        <Link href="/" className="min-w-0">
          <span className="block type-ui font-medium tracking-tight text-ink">
            AegisPass
          </span>
          <span className="block type-small text-slate">
            Agent Passport and treasury
          </span>
        </Link>

        <nav
          aria-label="Account navigation"
          className="flex items-center gap-4 type-small"
        >
          <Link
            href="/"
            className="text-slate transition-colors hover:text-ink"
          >
            Overview
          </Link>
          <a
            href={API_DOCS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden text-slate transition-colors hover:text-ink sm:inline"
          >
            API docs
          </a>
        </nav>
      </header>

      <div className="mx-auto grid w-full max-w-[1120px] flex-1 items-center gap-10 px-5 py-10 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:gap-14 lg:py-12">
        <section className="w-full max-w-md">
          <p className="type-small text-slate">{heading.eyebrow}</p>
          <h1 className="type-display mt-2 max-w-[13ch] text-balance text-ink">
            {heading.title}
          </h1>
          <p className="mt-4 max-w-[46ch] type-ui leading-relaxed text-slate">
            {heading.blurb}
          </p>

          <div className="panel mt-6 p-5 sm:p-6">{children}</div>
        </section>

        <aside className="hidden lg:block">
          <div className="panel p-5">
            <div className="flex items-baseline justify-between gap-4 border-b border-rule pb-3">
              <div>
                <p className="type-small text-slate">Specimen</p>
                <p className="type-subhead mt-0.5 text-ink">Agent Passport</p>
              </div>
              <span className="type-small text-seal">Contract values</span>
            </div>

            <dl className="mt-4 divide-y divide-rule border-y border-rule">
              {SPECIMEN_ROWS.map(([term, value]) => (
                <div
                  key={term}
                  className="flex items-baseline justify-between gap-4 py-2"
                >
                  <dt className="type-small text-slate">{term}</dt>
                  <dd className="type-small text-ink">{value}</dd>
                </div>
              ))}
            </dl>

            <div className="mt-4 border-t border-rule pt-3">
              <p className="type-small leading-relaxed text-slate">
                The public key is stored with the agent record. The private seed
                is wrapped with AES-256-GCM and never leaves the server
                envelope.
              </p>
            </div>

            <p className="mt-4 border-t border-rule pt-3 type-small leading-relaxed text-slate">
              A passport is a short-lived token. It authorises a call only when
              paired with an ed25519 signature over the exact method, path,
              query, and body digest.
            </p>
          </div>
        </aside>
      </div>

      <footer className="mx-auto flex w-full max-w-[1120px] flex-wrap items-center justify-between gap-2 border-t border-rule px-5 py-4 type-small text-slate sm:px-8">
        <span>AegisPass</span>
        <span>WebAuthn, Ed25519, RFC 9421</span>
      </footer>
    </main>
  );
}
