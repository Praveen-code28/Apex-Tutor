"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { ApexFlowHeader } from "@/components/apex/ApexFlowHeader";
import { ApexToast, useApexToast } from "@/components/apex/ApexToast";
import { MarkdownMath } from "@/components/MarkdownMath";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Fingerprint,
  Gauge,
  Hash,
  Info,
  Link2,
  Loader,
  RotateCcw,
  Share2,
  ShieldCheck,
  Trophy,
  X,
} from "@/components/icons";
import {
  asRecord,
  metCount,
  numberValue,
  percent,
  rubricCriteria,
  signedPercent,
  textValue,
} from "@/lib/apex";
import { ApiError, getReceipt, verifyReceipt } from "@/lib/api";
import { formatDate, formatRelative, shortHash } from "@/lib/format";
import type { Receipt, ReceiptVerify } from "@/lib/types";

function verdict(score: number | null): { title: string; body: string } {
  if (score == null) {
    return {
      title: "Evidence recorded",
      body: "The receipt captures this attempt even though no numeric score was stored.",
    };
  }
  if (score >= 75) {
    return {
      title: "Strong enough to teach",
      body: "The learner explained the idea, its cause, and a boundary case in their own words.",
    };
  }
  if (score >= 55) {
    return {
      title: "Developing understanding",
      body: "The core idea is present. The next pass should tighten the causal chain and edge cases.",
    };
  }
  return {
    title: "Another pass needed",
    body: "The attempt is recorded. Use the gaps below as the next teaching target.",
  };
}

export function LearningReceipt({
  receiptId,
  sessionId,
}: {
  receiptId: string;
  sessionId?: string;
}) {
  const { message: toast, show: showToast } = useApexToast();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [verification, setVerification] = useState<ReceiptVerify | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const [row, verify] = await Promise.all([getReceipt(receiptId), verifyReceipt(receiptId)]);
      setReceipt(row);
      setVerification(verify);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? `${err.message} (HTTP ${err.status})`
          : "Could not load this receipt. Is the API reachable on port 8000?",
      );
    } finally {
      setLoading(false);
    }
  }, [receiptId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function copyText(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      showToast(`${label} copied`);
    } catch {
      showToast("Clipboard is unavailable in this browser");
    }
  }

  async function share() {
    if (!receipt) return;
    const url = window.location.href;
    const text = `${receipt.learner.display_name} earned a SHA-256 proof of learning in ${receipt.concept.title}.`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Apex Tutor proof of learning", text, url });
        return;
      } catch {
        // The learner closed the share sheet; fall back to copying.
      }
    }
    await copyText(url, "Receipt link");
  }

  async function reVerify() {
    setVerifying(true);
    try {
      setVerification(await verifyReceipt(receiptId));
      showToast("Chain re-verified");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Verification failed");
    } finally {
      setVerifying(false);
    }
  }

  if (error) {
    return (
      <div className="flex min-h-dvh flex-col bg-apex-surface">
        <ApexFlowHeader step="receipt" />
        <main className="flex flex-1 items-center justify-center px-6 py-16">
          <div className="apex-shadow w-full max-w-md rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-7 text-center">
            <AlertTriangle className="mx-auto h-9 w-9 text-apex-error" />
            <h1 className="mt-3 font-apex-headline text-apex-headline-md text-apex-on-surface">
              Receipt unavailable
            </h1>
            <p className="mt-2 font-apex-body text-apex-body-md text-apex-on-surface-variant">{error}</p>
            <div className="mt-5 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => void load()}
                className="inline-flex items-center gap-1.5 rounded-apex-md bg-apex-primary px-4 py-2 font-apex-label text-apex-label-lg text-apex-on-primary"
              >
                <RotateCcw className="h-4 w-4" /> Retry
              </button>
              <Link
                href={sessionId ? `/learn/${sessionId}` : "/learn"}
                className="rounded-apex-md border border-apex-outline-variant px-4 py-2 font-apex-label text-apex-label-lg text-apex-on-surface"
              >
                Back to studio
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (loading || !receipt) {
    return (
      <div className="flex min-h-dvh flex-col bg-apex-surface">
        <ApexFlowHeader step="receipt" />
        <main className="flex flex-1 items-center justify-center">
          <div className="flex flex-col items-center gap-3 text-apex-on-surface-variant">
            <Loader className="h-6 w-6 text-apex-primary" />
            <p className="font-apex-label text-apex-label-md uppercase tracking-[0.14em]">
              Verifying the hash chain
            </p>
          </div>
        </main>
      </div>
    );
  }

  const payload = receipt.payload ?? {};
  const evidence = asRecord(payload.evidence);
  const mastery = asRecord(payload.mastery);
  const analytics = asRecord(payload.analytics);
  const agentTrace = asRecord(payload.agent_trace);
  const rubric = asRecord(evidence.rubric);

  const score = numberValue(evidence.score);
  const before = numberValue(mastery.before);
  const after = numberValue(mastery.after);
  const hake = numberValue(analytics.hake_gain);
  const nextReview = textValue(mastery.next_review);
  const criteria = rubricCriteria(rubric);
  const met = metCount(criteria);
  const valid = verification?.valid === true;
  const chainValid = verification?.chain_valid === true;
  const backSession = sessionId ?? receipt.session_id;
  const result = verdict(score);

  return (
    <div className="min-h-dvh bg-apex-surface text-apex-on-surface">
      <ApexFlowHeader
        step="receipt"
        learnerName={receipt.learner.display_name}
        conceptTitle={receipt.concept.title}
        mastery={after}
      >
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-apex-full border border-apex-outline-variant bg-apex-surface-lowest px-3 py-1.5 font-apex-label text-apex-label-md text-apex-on-surface transition-colors hover:bg-apex-surface-low print:hidden"
        >
          Print
        </button>
      </ApexFlowHeader>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <div className="animate-rise apex-receipt-shadow overflow-hidden rounded-apex-xl border border-apex-outline-variant bg-white print:border-0 print:shadow-none">
          <div className="relative overflow-hidden border-b border-apex-outline-variant bg-apex-primary-container px-6 py-6 sm:px-8 sm:py-8">
            <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-apex-full bg-apex-primary/10" />
            <div className="pointer-events-none absolute -bottom-24 right-24 h-40 w-40 rounded-apex-full bg-apex-secondary/10" />

            <div className="relative">
              <p className="flex items-center gap-2 font-apex-label text-apex-label-sm uppercase tracking-[0.18em] text-apex-on-primary-container/80">
                <Fingerprint className="h-3.5 w-3.5" />
                SHA-256 proof of learning · receipt #{receipt.seq}
              </p>

              <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <h1 className="text-balance font-apex-headline text-apex-headline-lg text-apex-on-primary-container sm:text-apex-display-md">
                    {receipt.concept.title}
                  </h1>
                  <p className="mt-1.5 font-apex-body text-apex-body-lg text-apex-on-primary-container/85">
                    {receipt.learner.display_name} · {receipt.concept.chapter ?? "Mathematics"} ·{" "}
                    {formatDate(receipt.created_at)}
                  </p>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 rounded-apex-full px-3 py-1.5 font-apex-label text-apex-label-md ${
                    valid
                      ? "bg-apex-primary text-apex-on-primary"
                      : "bg-apex-error-container text-apex-on-error-container"
                  }`}
                >
                  {valid ? <ShieldCheck className="h-4 w-4" /> : <X className="h-4 w-4" />}
                  {valid ? "Chain verified" : "Verification failed"}
                </span>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-apex-full bg-white/70 px-2.5 py-1 font-apex-mono text-apex-label-sm text-apex-on-primary-container">
                  <Hash className="h-3 w-3" />
                  {shortHash(receipt.sha256)}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-apex-full bg-white/70 px-2.5 py-1 font-apex-mono text-apex-label-sm text-apex-on-primary-container">
                  <Link2 className="h-3 w-3" />
                  prev {shortHash(receipt.prev_hash ?? "genesis", 6)}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-apex-full bg-white/70 px-2.5 py-1 font-apex-label text-apex-label-sm text-apex-on-primary-container">
                  <Trophy className="h-3 w-3" />
                  {score == null ? "Evidence recorded" : `${Math.round(score)}/100`}
                </span>
              </div>
            </div>
          </div>

          <div className="grid lg:grid-cols-[1.25fr_0.75fr]">
            <div className="space-y-6 border-b border-apex-outline-variant p-6 sm:p-8 lg:border-b-0 lg:border-r">
              <section>
                <p className="font-apex-label text-apex-label-sm uppercase tracking-[0.16em] text-apex-on-surface-variant">
                  The claim
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-4">
                  <div className="flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-apex-full border-4 border-apex-primary/20 bg-apex-primary-container">
                    <span className="font-apex-headline text-2xl leading-none tabular-nums text-apex-on-primary-container">
                      {score == null ? "—" : Math.round(score)}
                    </span>
                    <span className="font-apex-label text-apex-label-sm text-apex-on-primary-container/70">
                      /100
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-apex-headline text-apex-headline-md text-apex-on-surface">
                      {result.title}
                    </h2>
                    <p className="mt-0.5 font-apex-body text-apex-body-md leading-relaxed text-apex-on-surface-variant">
                      {result.body}
                    </p>
                    <p className="mt-1 font-apex-label text-apex-label-sm uppercase tracking-wide text-apex-on-surface-variant">
                      {String(evidence.kind ?? "assessment").replace("_", "-")} · confidence{" "}
                      {evidence.confidence == null ? "—" : percent(numberValue(evidence.confidence))}
                    </p>
                  </div>
                </div>

                {textValue(evidence.feedback) && (
                  <MarkdownMath
                    text={textValue(evidence.feedback)}
                    tone="light"
                    className="mt-4 rounded-apex-lg border border-apex-outline-variant bg-apex-surface-low p-3.5 font-apex-body text-apex-body-md leading-relaxed text-apex-on-surface"
                  />
                )}
              </section>

              <section>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-apex-headline text-apex-title-md text-apex-on-surface">
                    Rubric checks
                  </h3>
                  <span className="rounded-apex-full bg-apex-surface-low px-2 py-0.5 font-apex-mono text-apex-label-sm tabular-nums text-apex-on-surface-variant">
                    {met}/4 met
                  </span>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {criteria.map((criterion) => (
                    <div
                      key={criterion.key}
                      className={`rounded-apex-lg border p-3 ${
                        criterion.met
                          ? "border-apex-primary/25 bg-apex-primary-container/40"
                          : "border-apex-outline-variant bg-apex-surface-lowest"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 font-apex-label text-apex-label-lg text-apex-on-surface">
                          <span
                            className={`flex h-4 w-4 items-center justify-center rounded-apex-full ${
                              criterion.met
                                ? "bg-apex-primary text-apex-on-primary"
                                : "bg-apex-tertiary-container text-apex-on-tertiary-container"
                            }`}
                          >
                            {criterion.met ? <Check className="h-2.5 w-2.5" /> : <X className="h-2.5 w-2.5" />}
                          </span>
                          {criterion.label}
                        </span>
                        <span className="font-apex-mono text-apex-label-sm tabular-nums text-apex-on-surface-variant">
                          {criterion.score == null ? "—" : `${Math.round(criterion.score)}`}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-apex-full bg-apex-surface-high">
                        <span
                          className={`block h-full rounded-apex-full ${
                            criterion.met ? "bg-apex-primary" : "bg-apex-tertiary"
                          }`}
                          style={{ width: `${Math.max(0, Math.min(100, criterion.score ?? 0))}%` }}
                        />
                      </div>
                      <p className="mt-1 font-apex-body text-apex-label-sm text-apex-on-surface-variant">
                        {criterion.description}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              <section>
                <h3 className="font-apex-headline text-apex-title-md text-apex-on-surface">
                  Mastery movement
                </h3>
                <div className="mt-2 space-y-2.5">
                  {[
                    { label: "Before", value: before, color: "#9b4500" },
                    { label: "After", value: after, color: "#005d42" },
                  ].map((row) => (
                    <div key={row.label}>
                      <div className="flex items-center justify-between font-apex-label text-apex-label-md">
                        <span className="text-apex-on-surface-variant">{row.label}</span>
                        <span className="font-apex-mono tabular-nums text-apex-on-surface">
                          {percent(row.value)}
                        </span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-apex-full bg-apex-surface-high">
                        <span
                          className="block h-full rounded-apex-full"
                          style={{
                            width: `${Math.max(0, Math.min(1, row.value ?? 0)) * 100}%`,
                            backgroundColor: row.color,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-apex-lg bg-apex-primary-container px-3 py-2">
                    <p className="font-apex-label text-apex-label-sm uppercase tracking-wide text-apex-on-primary-container/70">
                      Hake gain
                    </p>
                    <p className="font-apex-mono text-apex-label-lg tabular-nums text-apex-on-primary-container">
                      {signedPercent(hake)}
                    </p>
                  </div>
                  <div className="rounded-apex-lg bg-apex-surface-low px-3 py-2">
                    <p className="font-apex-label text-apex-label-sm uppercase tracking-wide text-apex-on-surface-variant">
                      BKT posterior
                    </p>
                    <p className="font-apex-mono text-apex-label-lg tabular-nums text-apex-on-surface">
                      {percent(numberValue(analytics.bkt_posterior))}
                    </p>
                  </div>
                </div>
              </section>

              <section>
                <h3 className="font-apex-headline text-apex-title-md text-apex-on-surface">
                  Evidence hashes
                </h3>
                <div className="mt-2 space-y-1.5">
                  {[
                    { label: "prompt", value: textValue(evidence.prompt_sha256) },
                    { label: "response", value: textValue(evidence.response_sha256) },
                    { label: "transcript", value: textValue(agentTrace.transcript_sha256) },
                  ].map((row) => (
                    <div
                      key={row.label}
                      className="flex items-center gap-2 rounded-apex-md bg-apex-surface-low px-2.5 py-1.5"
                    >
                      <span className="w-20 shrink-0 font-apex-label text-apex-label-sm uppercase tracking-wide text-apex-on-surface-variant">
                        {row.label}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-apex-mono text-apex-label-sm text-apex-on-surface">
                        {row.value || "—"}
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyText(row.value, `${row.label} hash`)}
                        disabled={!row.value}
                        className="shrink-0 rounded-apex-full p-1 text-apex-on-surface-variant transition-colors hover:bg-apex-surface-high hover:text-apex-on-surface disabled:opacity-40"
                        aria-label={`Copy ${row.label} hash`}
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            <div className="space-y-5 p-6 sm:p-8">
              <section>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-apex-headline text-apex-title-md text-apex-on-surface">
                    <ShieldCheck className="h-4 w-4 text-apex-primary" />
                    Hash chain
                  </h2>
                  <button
                    type="button"
                    onClick={reVerify}
                    disabled={verifying}
                    className="inline-flex items-center gap-1 rounded-apex-full border border-apex-outline-variant px-2 py-0.5 font-apex-label text-apex-label-sm text-apex-on-surface-variant transition-colors hover:text-apex-on-surface disabled:opacity-50"
                  >
                    {verifying ? <Loader className="h-2.5 w-2.5" /> : <RotateCcw className="h-2.5 w-2.5" />}
                    re-verify
                  </button>
                </div>

                <div className="mt-2 rounded-apex-lg border border-apex-outline-variant bg-apex-surface-low p-3">
                  <p className="font-apex-label text-apex-label-sm uppercase tracking-wide text-apex-on-surface-variant">
                    sha256
                  </p>
                  <p className="mt-0.5 break-all font-apex-mono text-apex-label-sm leading-relaxed text-apex-primary">
                    {receipt.sha256}
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <p className="font-apex-label text-apex-label-sm uppercase tracking-wide text-apex-on-surface-variant">
                      previous
                    </p>
                    <button
                      type="button"
                      onClick={() => void copyText(receipt.sha256, "Receipt hash")}
                      className="inline-flex items-center gap-1 font-apex-label text-apex-label-sm text-apex-on-surface-variant hover:text-apex-primary"
                    >
                      <Copy className="h-2.5 w-2.5" /> copy
                    </button>
                  </div>
                  <p className="mt-0.5 break-all font-apex-mono text-apex-label-sm text-apex-on-surface-variant">
                    {receipt.prev_hash ?? "genesis"}
                  </p>
                </div>

                <div className="mt-2 space-y-1">
                  {(verification?.rows ?? []).slice(-5).map((row) => {
                    const current = row.receipt_id === receipt.id;
                    return (
                      <div
                        key={row.receipt_id}
                        className={`flex items-center gap-2 rounded-apex-md px-2 py-1.5 ${
                          current ? "bg-apex-primary-container" : "bg-apex-surface-low"
                        }`}
                      >
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded-apex-full ${
                            row.valid
                              ? "bg-apex-primary text-apex-on-primary"
                              : "bg-apex-error-container text-apex-on-error-container"
                          }`}
                        >
                          {row.valid ? <Check className="h-2.5 w-2.5" /> : <X className="h-2.5 w-2.5" />}
                        </span>
                        <span className="font-apex-mono text-apex-label-sm text-apex-on-surface-variant">
                          #{row.seq}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-apex-mono text-apex-label-sm text-apex-on-surface">
                          {shortHash(row.actual, 6)}
                        </span>
                        {current && (
                          <span className="font-apex-label text-apex-label-sm text-apex-primary">
                            this
                          </span>
                        )}
                      </div>
                    );
                  })}
                  {!verification?.rows.length && (
                    <p className="font-apex-body text-apex-label-sm text-apex-on-surface-variant">
                      No chain rows were returned.
                    </p>
                  )}
                </div>
                <p className="mt-1.5 flex items-center gap-1.5 font-apex-body text-apex-label-sm text-apex-on-surface-variant">
                  <CheckCircle2 className="h-3 w-3 text-apex-primary" />
                  {verification?.checked ?? 0} receipts checked ·{" "}
                  {chainValid ? "chain intact" : "chain warning"}
                </p>
              </section>

              <section className="rounded-apex-lg border border-apex-outline-variant bg-apex-surface-low p-3">
                <p className="flex items-center gap-1.5 font-apex-label text-apex-label-sm uppercase tracking-wide text-apex-on-surface-variant">
                  <CalendarClock className="h-3.5 w-3.5 text-apex-tertiary" />
                  Next FSRS review
                </p>
                <p className="mt-1 font-apex-body text-apex-body-md text-apex-on-surface">
                  {nextReview ? formatRelative(nextReview) : "Not scheduled"}
                </p>
                <p className="font-apex-body text-apex-label-sm text-apex-on-surface-variant">
                  {nextReview ? formatDate(nextReview) : "Complete another proof to schedule one."}
                </p>
              </section>

              <section className="rounded-apex-lg border border-apex-tertiary/25 bg-apex-tertiary-container/50 p-3">
                <p className="flex items-center gap-1.5 font-apex-label text-apex-label-sm uppercase tracking-wide text-apex-on-tertiary-container">
                  <Info className="h-3.5 w-3.5" />
                  Not a credential
                </p>
                <p className="mt-1 font-apex-body text-apex-label-sm leading-relaxed text-apex-on-tertiary-container">
                  This proves the integrity of a tutoring interaction, not identity or unaided
                  ability. The chain is append-only: editing any earlier receipt breaks every later
                  digest.
                </p>
              </section>

              <div className="flex flex-col gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => void share()}
                  className="inline-flex items-center justify-center gap-2 rounded-apex-md bg-apex-primary px-4 py-2.5 font-apex-label text-apex-label-lg text-apex-on-primary transition-colors hover:bg-apex-on-primary-container"
                >
                  <Share2 className="h-4 w-4" /> Share this proof
                </button>
                <a
                  href={receipt.verify_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-apex-md border border-apex-outline-variant px-4 py-2.5 font-apex-label text-apex-label-lg text-apex-on-surface transition-colors hover:bg-apex-surface-low"
                >
                  <ExternalLink className="h-4 w-4" /> Verify endpoint
                </a>
                <Link
                  href={`/learn/${backSession}`}
                  className="inline-flex items-center justify-center gap-2 rounded-apex-md px-4 py-2 font-apex-label text-apex-label-md text-apex-on-surface-variant transition-colors hover:bg-apex-surface-low hover:text-apex-on-surface"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to studio
                </Link>
              </div>

              <details className="rounded-apex-lg border border-apex-outline-variant bg-apex-surface-low print:hidden">
                <summary className="flex cursor-pointer items-center justify-between px-3 py-2 font-apex-label text-apex-label-sm text-apex-on-surface-variant">
                  <span>Canonical payload ({receipt.canonical.length} bytes)</span>
                  <span className="font-apex-mono">↗</span>
                </summary>
                <div className="border-t border-apex-outline-variant p-3">
                  <button
                    type="button"
                    onClick={() => void copyText(receipt.canonical, "Canonical payload")}
                    className="mb-2 inline-flex items-center gap-1 rounded-apex-full border border-apex-outline-variant px-2 py-0.5 font-apex-label text-apex-label-sm text-apex-on-surface-variant hover:text-apex-on-surface"
                  >
                    <Copy className="h-2.5 w-2.5" /> Copy canonical
                  </button>
                  <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all font-apex-mono text-[10px] leading-relaxed text-apex-on-surface-variant">
                    {receipt.canonical}
                  </pre>
                </div>
              </details>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-apex-outline-variant bg-apex-surface-low px-6 py-3 sm:px-8">
            <span className="flex items-center gap-1.5 font-apex-body text-apex-label-sm text-apex-on-surface-variant">
              <Gauge className="h-3.5 w-3.5 text-apex-primary" />
              Receipt schema apex.receipt/v1 · {numberValue(agentTrace.turn_count) ?? 0} turns
            </span>
            <span className="font-apex-mono text-apex-label-sm text-apex-on-surface-variant">
              {receipt.id.slice(0, 8)}… · {formatDate(receipt.created_at)}
            </span>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <p className="flex items-center gap-1.5 font-apex-body text-apex-body-md text-apex-on-surface-variant">
            <ShieldCheck className="h-4 w-4 text-apex-primary" />
            Re-hashing the canonical payload reproduces the digest above.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/learn/${backSession}/teach`}
              className="inline-flex items-center gap-1.5 rounded-apex-md border border-apex-secondary/40 bg-apex-secondary-container px-3.5 py-2 font-apex-label text-apex-label-md text-apex-on-secondary-container transition-colors hover:border-apex-secondary"
            >
              Keep teaching <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/learn"
              className="inline-flex items-center gap-1.5 rounded-apex-md border border-apex-outline-variant px-3.5 py-2 font-apex-label text-apex-label-md text-apex-on-surface transition-colors hover:bg-apex-surface-low"
            >
              Start another concept
            </Link>
          </div>
        </div>
      </main>

      <ApexToast message={toast} />
    </div>
  );
}
