"use client";

import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { ClientApiError } from "@/lib/client-http";
import {
  loginWithPasskey,
  registerWithPasskey,
  type CeremonyPhase,
} from "@/lib/webauthn";

type Mode = "login" | "register";

const PHASES: CeremonyPhase[] = ["challenge", "authenticator", "verify"];

const PHASE_LABEL: Record<CeremonyPhase, string> = {
  challenge: "Requesting a single-use challenge",
  authenticator: "Waiting for your authenticator",
  verify: "Verifying the assertion",
};

const COPY = {
  login: {
    submit: "Authenticate with passkey",
    busy: "Waiting for authenticator",
    hint: "The private half never leaves your device. The API stores only the public key.",
    switchText: "No account yet?",
    switchLabel: "Create an account",
    switchHref: "/register",
  },
  register: {
    submit: "Create passkey account",
    busy: "Waiting for authenticator",
    hint: "A passkey is bound to your device and origin. No password is ever created or sent.",
    switchText: "Already enrolled?",
    switchLabel: "Sign in instead",
    switchHref: "/login",
  },
} as const;

function describeFailure(error: unknown): string {
  if (error instanceof ClientApiError) return error.message;
  const name = error instanceof Error ? error.name : "";
  switch (name) {
    case "NotAllowedError":
      return "The authenticator prompt was dismissed or timed out.";
    case "InvalidStateError":
      return "This authenticator is already enrolled for that account.";
    case "SecurityError":
      return "Passkeys require the app to be opened at http://localhost:3000.";
    case "NotSupportedError":
      return "This browser or device cannot create a passkey.";
    case "AbortError":
      return "Another passkey request interrupted this one. Try again.";
    default:
      break;
  }
  if (error instanceof Error && error.message) return error.message;
  return "The ceremony did not complete. Try again.";
}

export function AuthForm({ mode }: { mode: Mode }) {
  const copy = COPY[mode];
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<CeremonyPhase | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);

  useEffect(() => {
    setSupported(browserSupportsWebAuthn());
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Enter the email bound to your passkey.");
      return;
    }
    if (mode === "register" && !displayName.trim()) {
      setError("Add a display name for this principal.");
      return;
    }

    setBusy(true);
    setPhase("challenge");
    try {
      if (mode === "register") {
        await registerWithPasskey(trimmedEmail, displayName.trim(), setPhase);
      } else {
        await loginWithPasskey(trimmedEmail, setPhase);
      }
      router.replace("/dashboard");
      router.refresh();
    } catch (failure) {
      setError(describeFailure(failure));
      setPhase(null);
      setBusy(false);
    }
  }

  const activeIndex = phase ? PHASES.indexOf(phase) : -1;

  return (
    <div>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div>
          <label htmlFor="email" className="type-small text-slate">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="username webauthn"
            spellCheck={false}
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={busy}
            placeholder="operator@example.com"
            className="field mt-1"
          />
        </div>

        {mode === "register" ? (
          <div>
            <label htmlFor="display-name" className="type-small text-slate">
              Display name
            </label>
            <input
              id="display-name"
              name="display-name"
              type="text"
              autoComplete="name"
              required
              maxLength={120}
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              disabled={busy}
              placeholder="Praveen Parth"
              className="field mt-1"
            />
          </div>
        ) : null}

        <button
          type="submit"
          disabled={busy || supported === false}
          aria-busy={busy}
          className="btn btn-primary w-full"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            className="size-4"
          >
            <path
              d="M12 3.5c-3.2 0-5.5 2.3-5.5 5.4V11m11-2.1V8.9c0-3.1-2.3-5.4-5.5-5.4Zm-7.6 7.5h9.2c.9 0 1.6.7 1.6 1.6v5.4c0 .9-.7 1.6-1.6 1.6H8.4c-.9 0-1.6-.7-1.6-1.6v-5.4c0-.9.7-1.6 1.6-1.6Z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="12" cy="16.4" r="1.4" fill="currentColor" />
          </svg>
          {busy ? copy.busy : copy.submit}
        </button>
      </form>

      <div aria-live="polite" className="mt-4">
        {error ? (
          <p
            role="alert"
            className="border border-seal px-3.5 py-2.5 type-small leading-relaxed text-seal"
          >
            {error}
          </p>
        ) : null}

        {busy ? (
          <ol className="border border-rule px-3.5 py-3">
            {PHASES.map((step, index) => {
              const done = index < activeIndex;
              const active = index === activeIndex;
              return (
                <li
                  key={step}
                  className={`flex items-center gap-2.5 py-0.5 type-small ${
                    active ? "text-ink" : "text-slate"
                  }`}
                >
                  <span
                    aria-hidden
                    className={`grid size-4 shrink-0 place-items-center border ${
                      active
                        ? "border-ink bg-ink text-chalk"
                        : done
                          ? "border-ink text-ink"
                          : "border-rule text-transparent"
                    }`}
                  >
                    <span className="text-[9px] leading-none">
                      {done ? "✓" : "•"}
                    </span>
                  </span>
                  {PHASE_LABEL[step]}
                </li>
              );
            })}
          </ol>
        ) : null}
      </div>

      {supported === false ? (
        <p className="mt-4 border border-seal px-3.5 py-2.5 type-small leading-relaxed text-seal">
          This browser does not expose WebAuthn. Use a recent Chrome, Edge, or
          Safari on a device with a platform authenticator or security key.
        </p>
      ) : null}

      <p className="mt-5 type-small leading-relaxed text-slate">{copy.hint}</p>

      <p className="mt-5 border-t border-rule pt-4 type-small text-slate">
        {copy.switchText}{" "}
        <Link
          href={copy.switchHref}
          className="tap font-medium text-press underline-offset-4 hover:underline"
        >
          {copy.switchLabel}
        </Link>
      </p>
    </div>
  );
}
