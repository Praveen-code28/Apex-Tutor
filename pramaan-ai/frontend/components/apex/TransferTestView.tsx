"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { ApexConfidenceSlider } from "@/components/apex/ApexConfidenceSlider";
import { ApexFlowHeader } from "@/components/apex/ApexFlowHeader";
import { ApexToast, useApexToast } from "@/components/apex/ApexToast";
import { ApexVoiceMic } from "@/components/apex/ApexVoiceMic";
import { MarkdownMath } from "@/components/MarkdownMath";
import { useApexSession } from "@/components/apex/useApexSession";
import { useFlow } from "@/components/apex/FlowProvider";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Info,
  Loader,
  RotateCcw,
  Target,
  Trophy,
  Zap,
} from "@/components/icons";
import { signedPercent } from "@/lib/apex";
import { ApiError, createAssessment, submitAssessment } from "@/lib/api";
import { pct, scorePct } from "@/lib/format";
import type { Assessment, Grading } from "@/lib/types";

const RUBRIC_ROWS: Array<{ key: string; label: string; hint: string }> = [
  { key: "accuracy", label: "Accuracy", hint: "Correct claim" },
  { key: "reasoning", label: "Reasoning", hint: "Why it works" },
  { key: "transfer", label: "Transfer", hint: "New context" },
  { key: "clarity", label: "Clarity", hint: "Plain language" },
];

function rubricNumber(rubric: Record<string, unknown> | null | undefined, key: string): number | null {
  if (!rubric) return null;
  const value = rubric[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function ScoreRing({ score }: { score: number }) {
  const size = 104;
  const stroke = 9;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference * (1 - clamped / 100);

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#e7e5e4" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={clamped >= 75 ? "#005d42" : clamped >= 50 ? "#9b4500" : "#ba1a1a"}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 700ms cubic-bezier(0.22,1,0.36,1)" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-apex-headline text-2xl leading-none tabular-nums text-apex-on-surface">
          {Math.round(clamped)}
        </span>
        <span className="font-apex-label text-apex-label-sm uppercase tracking-wide text-apex-on-surface-variant">
          / 100
        </span>
      </div>
    </div>
  );
}

export function TransferTestView({ sessionId }: { sessionId: string }) {
  const { lastConfidence, setLastConfidence, setReceipt } = useFlow();
  const { session, error: sessionError, loading, load } = useApexSession(sessionId);
  const { message: toast, show: showToast } = useApexToast();

  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [creating, setCreating] = useState(true);
  const [createError, setCreateError] = useState<string | null>(null);
  const [response, setResponse] = useState("");
  const [confidence, setConfidence] = useState(Math.round(lastConfidence * 100));
  const [submitting, setSubmitting] = useState(false);
  const [grading, setGrading] = useState<Grading | null>(null);
  const [error, setError] = useState<string | null>(null);

  const createdRef = useRef(false);

  async function generate() {
    setCreating(true);
    setCreateError(null);
    setGrading(null);
    setError(null);
    setResponse("");
    try {
      const created = await createAssessment(sessionId, "transfer");
      setAssessment(created);
    } catch (err) {
      setCreateError(
        err instanceof ApiError
          ? `${err.message} (HTTP ${err.status})`
          : "Could not write a transfer prompt. Check the API on port 8000.",
      );
    } finally {
      setCreating(false);
    }
  }

  useEffect(() => {
    if (createdRef.current) return;
    createdRef.current = true;
    void generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  async function submit() {
    if (!assessment || response.trim().length < 20 || submitting) return;
    const confidenceValue = Math.max(0, Math.min(1, confidence / 100));
    setSubmitting(true);
    setError(null);
    setLastConfidence(confidenceValue);
    try {
      const result = await submitAssessment(
        sessionId,
        assessment.id,
        response.trim(),
        confidenceValue,
      );
      setGrading(result);
      if (result.receipt) {
        setReceipt(result.receipt.id);
        showToast(`Proof receipt #${result.receipt.seq} minted`);
      } else {
        showToast("Transfer task graded");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Grading failed. Try submitting again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (sessionError) {
    return (
      <div className="flex min-h-dvh flex-col bg-apex-surface">
        <ApexFlowHeader step="transfer" />
        <main className="flex flex-1 items-center justify-center px-6 py-16">
          <div className="apex-shadow w-full max-w-md rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-7 text-center">
            <Info className="mx-auto h-9 w-9 text-apex-error" />
            <h1 className="mt-3 font-apex-headline text-apex-headline-md text-apex-on-surface">
              Transfer test unavailable
            </h1>
            <p className="mt-2 font-apex-body text-apex-body-md text-apex-on-surface-variant">
              {sessionError}
            </p>
            <button
              type="button"
              onClick={() => void load()}
              className="mt-5 rounded-apex-md bg-apex-primary px-4 py-2 font-apex-label text-apex-label-lg text-apex-on-primary"
            >
              Retry
            </button>
          </div>
        </main>
      </div>
    );
  }

  const words = response.trim() ? response.trim().split(/\s+/).length : 0;
  const rubric = grading?.rubric ?? null;
  const receipt = grading?.receipt ?? null;

  return (
    <div className="flex min-h-dvh flex-col bg-apex-surface text-apex-on-surface">
      <ApexFlowHeader
        step="transfer"
        learnerName={session?.learner.display_name}
        conceptTitle={session?.concept.title}
        mastery={session?.mastery.composite ?? null}
      />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <div className="animate-rise">
          <p className="flex items-center gap-2 font-apex-label text-apex-label-sm uppercase tracking-[0.16em] text-apex-tertiary">
            <Zap className="h-3.5 w-3.5" />
            Transfer checkpoint
          </p>
          <h1 className="mt-2 text-balance font-apex-headline text-apex-display-md-mobile text-apex-on-surface sm:text-apex-display-md">
            Use it somewhere new.
          </h1>
          <p className="mt-2 max-w-2xl font-apex-body text-apex-body-lg text-apex-on-surface-variant">
            A transfer test asks you to apply {session?.concept.title ?? "the concept"} to a fresh
            situation. The rubric rewards reasoning, not memorised wording.
          </p>
        </div>

        <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section className="apex-shadow flex flex-col gap-5 rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 rounded-apex-full bg-apex-tertiary-container px-3 py-1 font-apex-label text-apex-label-md text-apex-on-tertiary-container">
                <Award className="h-3.5 w-3.5" />
                Transfer task
              </span>
              <span className="flex items-center gap-1.5 font-apex-label text-apex-label-md text-apex-on-surface-variant">
                <CheckCircle2 className="h-3.5 w-3.5 text-apex-primary" />
                AI-graded rubric
              </span>
            </div>

            {creating ? (
              <div className="flex items-center gap-3 rounded-apex-lg border border-dashed border-apex-outline-variant bg-apex-surface-low px-4 py-6">
                <Loader className="h-5 w-5 text-apex-primary" />
                <p className="font-apex-body text-apex-body-md text-apex-on-surface-variant">
                  Writing a transfer prompt for {session?.concept.title ?? "this concept"}…
                </p>
              </div>
            ) : createError ? (
              <div className="rounded-apex-lg border border-apex-error/30 bg-apex-error-container p-4">
                <p className="font-apex-body text-apex-body-md text-apex-on-error-container">
                  {createError}
                </p>
                <button
                  type="button"
                  onClick={() => void generate()}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-apex-md bg-apex-on-error-container px-3 py-1.5 font-apex-label text-apex-label-md text-apex-on-error"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Try again
                </button>
              </div>
            ) : (
              <div className="rounded-apex-xl border border-apex-outline-variant bg-apex-surface-low p-4 sm:p-5">
                <p className="font-apex-label text-apex-label-sm uppercase tracking-[0.14em] text-apex-on-surface-variant">
                  Your prompt
                </p>
                <p className="mt-2 text-pretty font-apex-body text-apex-body-lg leading-relaxed text-apex-on-surface">
                  {assessment?.prompt}
                </p>
              </div>
            )}

            {!grading ? (
              <>
                <div className="flex flex-col gap-2">
                  <label
                    htmlFor="apex-transfer-response"
                    className="flex items-center justify-between gap-2 font-apex-label text-apex-label-lg text-apex-on-surface"
                  >
                    <span>Your reasoning</span>
                    <span className="font-apex-mono text-apex-label-sm tabular-nums text-apex-on-surface-variant">
                      {words} words
                    </span>
                  </label>
                  <div className="rounded-apex-lg border border-apex-outline-variant bg-apex-surface-lowest focus-within:border-apex-primary/40 focus-within:ring-2 focus-within:ring-apex-primary/15">
                    <textarea
                      id="apex-transfer-response"
                      rows={7}
                      value={response}
                      onChange={(event) => setResponse(event.target.value)}
                      maxLength={8000}
                      placeholder="Set up the situation, solve it, and explain why each step follows. Aim for at least a short paragraph."
                      className="max-h-80 min-h-[168px] w-full resize-y border-0 bg-transparent px-4 py-3 font-apex-body text-apex-body-lg text-apex-on-surface outline-none placeholder:text-apex-on-surface-variant"
                    />
                    <div className="flex items-center gap-2 border-t border-apex-outline-variant px-2.5 py-2">
                      <ApexVoiceMic
                        disabled={submitting || !assessment}
                        onTranscript={(transcript) =>
                          setResponse((previous) =>
                            previous ? `${previous} ${transcript}` : transcript,
                          )
                        }
                        onError={(message) => showToast(message)}
                      />
                      <span className="font-apex-body text-apex-label-sm text-apex-on-surface-variant">
                        Speak or type · grading is on substance, not polish
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-apex-lg border border-apex-outline-variant bg-apex-surface-low px-3.5 py-3">
                  <ApexConfidenceSlider
                    id="apex-transfer-confidence"
                    value={confidence}
                    onChange={setConfidence}
                    disabled={submitting}
                    label="How confident are you in this answer?"
                  />
                </div>

                {error && (
                  <p className="rounded-apex-lg border border-apex-error/30 bg-apex-error-container px-3.5 py-2.5 font-apex-body text-apex-body-md text-apex-on-error-container">
                    {error}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Link
                    href={`/learn/${sessionId}`}
                    className="inline-flex items-center gap-1.5 rounded-apex-md px-2.5 py-2 font-apex-label text-apex-label-lg text-apex-on-surface-variant transition-colors hover:bg-apex-surface-low hover:text-apex-on-surface"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back to studio
                  </Link>
                  <button
                    type="button"
                    onClick={() => void submit()}
                    disabled={submitting || !assessment || response.trim().length < 20}
                    className={`inline-flex items-center gap-2 rounded-apex-md px-5 py-2.5 font-apex-label text-apex-label-lg transition-colors ${
                      submitting || !assessment || response.trim().length < 20
                        ? "cursor-not-allowed bg-apex-surface-high text-apex-on-surface-variant"
                        : "bg-apex-primary text-apex-on-primary hover:bg-apex-on-primary-container"
                    }`}
                  >
                    {submitting ? (
                      <>
                        Grading &amp; minting <Loader className="h-4 w-4" />
                      </>
                    ) : (
                      <>
                        Submit for proof <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </div>
              </>
            ) : (
              <div className="animate-rise flex flex-col gap-5">
                <div className="flex flex-wrap items-center gap-5 rounded-apex-xl border border-apex-outline-variant bg-apex-surface-low p-4">
                  <ScoreRing score={grading.score} />
                  <div className="min-w-0 flex-1">
                    <p className="font-apex-label text-apex-label-sm uppercase tracking-[0.14em] text-apex-on-surface-variant">
                      Transfer score
                    </p>
                    <p className="mt-0.5 font-apex-headline text-apex-headline-lg text-apex-on-surface">
                      {grading.score >= 75
                        ? "Strong transfer"
                        : grading.score >= 55
                          ? "Developing transfer"
                          : "Needs another pass"}
                    </p>
                    <MarkdownMath
                      text={grading.feedback}
                      tone="light"
                      className="mt-1 font-apex-body text-apex-body-md text-apex-on-surface-variant"
                    />
                  </div>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  {RUBRIC_ROWS.map((row) => {
                    const value = rubricNumber(rubric, row.key);
                    return (
                      <div key={row.key} className="rounded-apex-lg border border-apex-outline-variant bg-apex-surface-lowest p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-apex-label text-apex-label-lg text-apex-on-surface">
                            {row.label}
                          </span>
                          <span className="font-apex-mono text-apex-label-md tabular-nums text-apex-on-surface">
                            {value == null ? "—" : scorePct(value)}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-apex-full bg-apex-surface-high">
                          <span
                            className={`block h-full rounded-apex-full ${
                              (value ?? 0) >= 75
                                ? "bg-apex-primary"
                                : (value ?? 0) >= 50
                                  ? "bg-apex-tertiary"
                                  : "bg-apex-error"
                            }`}
                            style={{ width: value == null ? "0%" : scorePct(value) }}
                          />
                        </div>
                        <p className="mt-1 font-apex-body text-apex-label-sm text-apex-on-surface-variant">
                          {row.hint}
                        </p>
                      </div>
                    );
                  })}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="font-apex-label text-apex-label-sm uppercase tracking-[0.14em] text-apex-primary">
                      Held up
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {(grading.strengths.length > 0
                        ? grading.strengths
                        : ["You attempted the transfer and produced evidence."]
                      )
                        .slice(0, 3)
                        .map((item) => (
                          <li
                            key={item}
                            className="flex gap-1.5 font-apex-body text-apex-body-md leading-relaxed text-apex-on-surface"
                          >
                            <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-apex-primary" />
                            {item}
                          </li>
                        ))}
                    </ul>
                  </div>
                  <div>
                    <p className="font-apex-label text-apex-label-sm uppercase tracking-[0.14em] text-apex-tertiary">
                      Next repair
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {(grading.gaps.length > 0
                        ? grading.gaps
                        : ["Push the same idea into a second example."]
                      )
                        .slice(0, 3)
                        .map((item) => (
                          <li
                            key={item}
                            className="flex gap-1.5 font-apex-body text-apex-body-md leading-relaxed text-apex-on-surface"
                          >
                            <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-apex-tertiary" />
                            {item}
                          </li>
                        ))}
                    </ul>
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  {receipt ? (
                    <Link
                      href={`/learn/${sessionId}/receipt/${receipt.id}`}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-apex-md bg-apex-primary px-4 py-2.5 font-apex-label text-apex-label-lg text-apex-on-primary transition-colors hover:bg-apex-on-primary-container"
                    >
                      <Trophy className="h-4 w-4" />
                      Open proof receipt #{receipt.seq}
                    </Link>
                  ) : null}
                  <Link
                    href={`/learn/${sessionId}/teach`}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-apex-md border border-apex-secondary/40 bg-apex-secondary-container px-4 py-2.5 font-apex-label text-apex-label-lg text-apex-on-secondary-container transition-colors hover:border-apex-secondary"
                  >
                    <Target className="h-4 w-4" />
                    Also teach the Novice AI
                  </Link>
                  <button
                    type="button"
                    onClick={() => void generate()}
                    className="inline-flex items-center justify-center gap-2 rounded-apex-md border border-apex-outline-variant px-4 py-2.5 font-apex-label text-apex-label-lg text-apex-on-surface-variant transition-colors hover:bg-apex-surface-low hover:text-apex-on-surface"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Another task
                  </button>
                </div>
              </div>
            )}
          </section>

          <aside className="flex flex-col gap-4">
            <section className="apex-shadow rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-4">
              <h2 className="font-apex-headline text-apex-title-md text-apex-on-surface">
                What this measures
              </h2>
              <ul className="mt-2.5 space-y-2.5">
                {[
                  {
                    title: "Far transfer",
                    body: "Can you use the idea when the surface details change?",
                  },
                  {
                    title: "Causal reasoning",
                    body: "Do you explain why the method works, not just what to do?",
                  },
                  {
                    title: "Boundary awareness",
                    body: "Do you notice when the rule stops applying?",
                  },
                ].map((item) => (
                  <li key={item.title} className="flex gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-apex-primary" />
                    <span>
                      <span className="block font-apex-label text-apex-label-lg text-apex-on-surface">
                        {item.title}
                      </span>
                      <span className="block font-apex-body text-apex-label-sm leading-relaxed text-apex-on-surface-variant">
                        {item.body}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-4">
              <h2 className="font-apex-headline text-apex-title-md text-apex-on-surface">
                Mastery movement
              </h2>
              {grading ? (
                <div className="mt-3 space-y-3">
                  {[
                    { label: "Before", value: grading.mastery_before, color: "#9b4500" },
                    { label: "After", value: grading.mastery_after, color: "#005d42" },
                  ].map((row) => (
                    <div key={row.label}>
                      <div className="flex items-center justify-between font-apex-label text-apex-label-md">
                        <span className="text-apex-on-surface-variant">{row.label}</span>
                        <span className="font-apex-mono tabular-nums text-apex-on-surface">
                          {pct(row.value)}
                        </span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-apex-full bg-apex-surface-high">
                        <span
                          className="block h-full rounded-apex-full"
                          style={{ width: pct(row.value), backgroundColor: row.color }}
                        />
                      </div>
                    </div>
                  ))}
                  <div className="flex items-center justify-between rounded-apex-lg bg-apex-primary-container px-3 py-2">
                    <span className="font-apex-label text-apex-label-md text-apex-on-primary-container">
                      Hake gain
                    </span>
                    <span className="font-apex-mono text-apex-label-lg tabular-nums text-apex-on-primary-container">
                      {signedPercent(grading.hake_gain)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-apex-label text-apex-label-md">
                    <span className="text-apex-on-surface-variant">Brier error</span>
                    <span className="font-apex-mono tabular-nums text-apex-on-surface">
                      {grading.brier.toFixed(3)}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="mt-2 font-apex-body text-apex-body-md text-apex-on-surface-variant">
                  {loading
                    ? "Loading the current mastery estimate…"
                    : "Your mastery before and after this attempt will appear here after grading."}
                </p>
              )}
            </section>

            <section className="rounded-apex-xl border border-apex-outline-variant bg-apex-tertiary-container/60 p-4">
              <p className="flex items-center gap-1.5 font-apex-label text-apex-label-sm uppercase tracking-[0.14em] text-apex-on-tertiary-container">
                <Info className="h-3.5 w-3.5" />
                Integrity note
              </p>
              <p className="mt-1.5 font-apex-body text-apex-body-md leading-relaxed text-apex-on-tertiary-container">
                Grading uses the deterministic rubric when the LLM is offline. The receipt records
                the prompt hash, your response hash, and the mastery movement.
              </p>
            </section>
          </aside>
        </div>
      </main>

      <ApexToast message={toast} />
    </div>
  );
}
