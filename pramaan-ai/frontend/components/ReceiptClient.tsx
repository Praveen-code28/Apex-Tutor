"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { CopyButton } from "@/components/CopyButton";
import { MarkdownMath } from "@/components/MarkdownMath";
import { Seal } from "@/components/Seal";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ExternalLink,
  Fingerprint,
  Hash,
  Link2,
  Loader,
  RotateCcw,
  ShieldCheck,
  X,
} from "@/components/icons";
import { ApiError, getReceipt, verifyReceipt } from "@/lib/api";
import { formatDate, pct, scorePct, shortHash } from "@/lib/format";
import type { Receipt, ReceiptVerify } from "@/lib/types";

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function Stat({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="rounded-lg border border-line-soft bg-ink-2/60 px-3 py-2">
      <p className="eyebrow text-[0.58rem]">{label}</p>
      <p className={`mt-1 text-sm text-parchment ${mono ? "break-all font-mono text-[0.72rem]" : ""}`}>
        {value}
      </p>
    </div>
  );
}

export function ReceiptClient({ receiptId }: { receiptId: string }) {
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [verification, setVerification] = useState<ReceiptVerify | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [row, verify] = await Promise.all([
        getReceipt(receiptId),
        verifyReceipt(receiptId),
      ]);
      setReceipt(row);
      setVerification(verify);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not load this receipt. Is the API reachable?",
      );
    }
  }, [receiptId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function refreshVerification() {
    setVerifying(true);
    try {
      setVerification(await verifyReceipt(receiptId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Verification failed.");
    } finally {
      setVerifying(false);
    }
  }

  if (error) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center px-6 text-center">
        <AlertTriangle className="h-10 w-10 text-rose" />
        <h1 className="wordmark mt-4 text-2xl">Receipt unavailable</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">{error}</p>
        <div className="mt-6 flex gap-2">
          <button type="button" className="btn btn-primary" onClick={() => void load()}>
            <RotateCcw className="h-4 w-4" /> Retry
          </button>
          <Link className="btn btn-ghost" href="/">
            Back home
          </Link>
        </div>
      </main>
    );
  }

  if (!receipt) {
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-muted">
          <Loader className="h-6 w-6" />
          <p className="eyebrow">Verifying the chain</p>
        </div>
      </main>
    );
  }

  const payload = receipt.payload ?? {};
  const evidence = asRecord(payload.evidence);
  const mastery = asRecord(payload.mastery);
  const analytics = asRecord(payload.analytics);
  const agentTrace = asRecord(payload.agent_trace);
  const curriculum = Array.isArray(payload.curriculum) ? payload.curriculum : [];
  const valid = verification?.valid === true;
  const chainValid = verification?.chain_valid === true;

  return (
    <main className="grain min-h-dvh">
      <header className="border-b border-line-soft">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2.5">
            <Seal className="h-8 w-8" />
            <span className="wordmark text-lg">Apex Tutor</span>
          </Link>
          <Link className="btn btn-ghost !text-xs" href={`/studio/${receipt.session_id}`}>
            <ArrowLeft className="h-3.5 w-3.5" /> Back to studio
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-6 pb-16 pt-10">
        <div className="animate-rise">
          <p className="eyebrow flex items-center gap-2">
            <Fingerprint className="h-3.5 w-3.5 text-saffron" />
            SHA-256 proof of learning · receipt #{receipt.seq}
          </p>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="display-title text-4xl sm:text-5xl">{receipt.concept.title}</h1>
              <p className="mt-2 text-sm text-muted">
                {receipt.learner.display_name} · {receipt.concept.chapter ?? "Mathematics"} ·{" "}
                {formatDate(receipt.created_at)}
              </p>
            </div>
            <div
              className={`flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold ${
                valid
                  ? "border-teal/40 bg-teal/10 text-teal"
                  : "border-rose/40 bg-rose/10 text-rose"
              }`}
            >
              {valid ? <ShieldCheck className="h-4 w-4" /> : <X className="h-4 w-4" />}
              {valid ? "Chain verified" : "Verification failed"}
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <span className="pill">
              <Hash className="h-3 w-3" /> {shortHash(receipt.sha256)}
            </span>
            <span className="pill">
              <Link2 className="h-3 w-3" /> previous {shortHash(receipt.prev_hash ?? "genesis", 6)}
            </span>
            <button
              type="button"
              className="pill hover:text-parchment"
              onClick={refreshVerification}
              disabled={verifying}
            >
              {verifying ? <Loader className="h-3 w-3" /> : <RotateCcw className="h-3 w-3" />}
              re-verify
            </button>
          </div>
        </div>

        <div className="mt-8 grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
          <div className="space-y-4">
            <section className="surface p-5">
              <h2 className="wordmark text-xl">The claim</h2>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                What the learner demonstrated, and how the mastery model moved.
              </p>
              <div className="mt-4 grid gap-2 sm:grid-cols-3">
                <Stat
                  label="Assessment"
                  value={String(evidence.kind ?? "—").replace("_", "-")}
                />
                <Stat
                  label="Score"
                  value={num(evidence.score) == null ? "—" : scorePct(num(evidence.score))}
                />
                <Stat
                  label="Confidence"
                  value={
                    num(evidence.confidence) == null ? "—" : pct(num(evidence.confidence))
                  }
                />
                <Stat
                  label="Mastery before"
                  value={num(mastery.before) == null ? "—" : pct(num(mastery.before))}
                />
                <Stat
                  label="Mastery after"
                  value={num(mastery.after) == null ? "—" : pct(num(mastery.after))}
                />
                <Stat
                  label="Hake gain"
                  value={
                    num(analytics.hake_gain) == null
                      ? "—"
                      : `${num(analytics.hake_gain)! >= 0 ? "+" : ""}${num(analytics.hake_gain)!.toFixed(2)}`
                  }
                />
              </div>

              {text(evidence.feedback) && (
                <MarkdownMath
                  text={text(evidence.feedback)}
                  tone="dark"
                  className="mt-3 rounded-lg border border-line-soft bg-ink-2/50 p-3 text-[0.82rem] leading-relaxed text-parchment"
                />
              )}

              <div className="mt-4">
                <p className="eyebrow text-[0.6rem]">Evidence hashes</p>
                <div className="mt-1.5 space-y-1 font-mono text-[0.65rem] text-muted">
                  <p className="break-all">
                    <span className="text-parchment/70">prompt</span>{" "}
                    {text(evidence.prompt_sha256)}
                  </p>
                  <p className="break-all">
                    <span className="text-parchment/70">response</span>{" "}
                    {text(evidence.response_sha256)}
                  </p>
                  <p className="break-all">
                    <span className="text-parchment/70">transcript</span>{" "}
                    {text(agentTrace.transcript_sha256)}
                  </p>
                </div>
              </div>

              {curriculum.length > 0 && (
                <div className="mt-4">
                  <p className="eyebrow text-[0.6rem]">Curriculum cited</p>
                  <ul className="mt-1.5 space-y-1">
                    {curriculum.slice(0, 4).map((item, index) => {
                      const chunk = asRecord(item);
                      return (
                        <li key={index} className="text-[0.72rem] text-muted">
                          {text(chunk.chapter) || "NCERT"} ·{" "}
                          {text(chunk.section) || text(chunk.chunk_id)}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>

            <section className="surface p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="wordmark text-xl">Hash chain</h2>
                <CopyButton text={receipt.sha256} label="Copy hash" />
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Each receipt commits to its canonical payload, the previous
                receipt hash, and its sequence number. Re-hashing the canonical
                JSON reproduces this digest.
              </p>

              <div className="mt-4 rounded-xl border border-line-soft bg-ink-2/70 p-3">
                <p className="eyebrow text-[0.58rem]">sha256</p>
                <p className="mt-1 break-all font-mono text-[0.72rem] leading-relaxed text-teal">
                  {receipt.sha256}
                </p>
                <p className="mt-3 eyebrow text-[0.58rem]">previous</p>
                <p className="mt-1 break-all font-mono text-[0.68rem] text-muted">
                  {receipt.prev_hash ?? "genesis"}
                </p>
              </div>

              <details className="mt-3 rounded-lg border border-line-soft bg-ink-2/40">
                <summary className="flex cursor-pointer items-center justify-between px-3 py-2 text-xs text-muted">
                  <span>Canonical payload ({receipt.canonical.length} bytes)</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </summary>
                <div className="border-t border-line-soft p-3">
                  <div className="mb-2 flex justify-end">
                    <CopyButton text={receipt.canonical} label="Copy canonical" />
                  </div>
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all font-mono text-[0.62rem] leading-relaxed text-muted">
                    {receipt.canonical}
                  </pre>
                </div>
              </details>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <a
                  className="btn btn-ghost !px-2.5 !py-1.5 !text-[0.68rem]"
                  href={receipt.verify_url}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink className="h-3 w-3" /> Verify endpoint
                </a>
                <CopyButton
                  text={receipt.verify_url}
                  label="Copy verify URL"
                  className="btn btn-quiet !px-2 !py-1 !text-[0.68rem]"
                />
              </div>
            </section>

            <section className="surface p-5">
              <div className="flex items-center justify-between">
                <h2 className="wordmark text-xl">Chain check</h2>
                <span className={`pill ${chainValid ? "border-teal/40 text-teal" : "border-rose/40 text-rose"}`}>
                  {verification?.checked ?? 0} receipts
                </span>
              </div>
              <div className="mt-3 space-y-1.5">
                {(verification?.rows ?? []).map((row) => {
                  const isCurrent = row.receipt_id === receipt.id;
                  return (
                    <div
                      key={row.receipt_id}
                      className={`flex items-center gap-3 rounded-lg border px-3 py-2 ${
                        isCurrent
                          ? "border-saffron/40 bg-saffron/[0.07]"
                          : "border-line-soft bg-ink-2/40"
                      }`}
                    >
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded-full ${
                          row.valid ? "bg-teal/15 text-teal" : "bg-rose/15 text-rose"
                        }`}
                      >
                        {row.valid ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                      </span>
                      <span className="font-mono text-[0.68rem] text-muted">#{row.seq}</span>
                      <span className="flex-1 truncate font-mono text-[0.66rem] text-parchment/80">
                        {row.actual}
                      </span>
                      {isCurrent && (
                        <span className="pill border-saffron/40 text-saffron">this</span>
                      )}
                    </div>
                  );
                })}
                {!verification?.rows.length && (
                  <p className="text-xs text-muted">No chain rows returned.</p>
                )}
              </div>
            </section>
          </div>

          <div className="space-y-4">
            <section className="surface p-5">
              <h2 className="wordmark text-lg">What this proves</h2>
              <ul className="mt-3 space-y-2.5 text-[0.8rem] leading-relaxed text-muted">
                <li className="flex gap-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal" />
                  A specific learner answered a specific assessment prompt at a
                  specific time.
                </li>
                <li className="flex gap-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal" />
                  The mastery estimate before and after the attempt are recorded
                  and linked by hash.
                </li>
                <li className="flex gap-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal" />
                  The chain is append-only: changing any earlier receipt breaks
                  every later digest.
                </li>
              </ul>
              <div className="mt-4 rounded-lg border border-saffron/25 bg-saffron/[0.06] p-3">
                <p className="text-[0.68rem] uppercase tracking-wider text-saffron">Not a credential</p>
                <p className="mt-1 text-[0.75rem] leading-relaxed text-parchment/90">
                  This is evidence of a tutoring interaction, not a government or
                  board certificate. Verification proves integrity, not identity
                  or unaided ability.
                </p>
              </div>
            </section>

            <section className="surface p-5">
              <h2 className="wordmark text-lg">Payload</h2>
              <p className="mt-1 text-[0.7rem] text-muted">
                Issued by {text(asRecord(payload.learner).display_name) || receipt.learner.display_name}
              </p>
              <pre className="mt-3 max-h-[420px] overflow-auto whitespace-pre-wrap break-all rounded-lg border border-line-soft bg-ink-2/60 p-3 font-mono text-[0.6rem] leading-relaxed text-muted">
                {JSON.stringify(payload, null, 2)}
              </pre>
            </section>

            <section className="surface p-5">
              <h2 className="wordmark text-lg">Receipt facts</h2>
              <dl className="mt-3 space-y-2 text-[0.72rem]">
                {[
                  ["Receipt id", receipt.id],
                  ["Session", receipt.session_id],
                  ["Sequence", String(receipt.seq)],
                  ["Issued", formatDate(receipt.created_at)],
                  ["Agent trace", `${String(agentTrace.turn_count ?? "—")} turns`],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4">
                    <dt className="text-muted">{label}</dt>
                    <dd className="truncate text-right font-mono text-parchment/80">{value}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-[0.65rem] leading-relaxed text-muted">
                Verify by recomputing{" "}
                <span className="font-mono text-parchment/80">
                  sha256(canonical + &quot;|&quot; + prev_hash + &quot;|&quot; + seq)
                </span>
                . The previous hash is <span className="font-mono">genesis</span> for the
                first receipt in a learner&apos;s chain.
              </p>
            </section>
          </div>
        </div>

        <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-5 text-xs text-muted">
          <span>Apex Tutor · receipt schema apex.receipt/v1</span>
          <div className="flex items-center gap-2">
            <Link className="btn btn-quiet !text-xs" href={`/studio/${receipt.session_id}`}>
              Return to studio <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link className="btn btn-quiet !text-xs" href="/">
              Home
            </Link>
          </div>
        </footer>
      </div>
    </main>
  );
}
