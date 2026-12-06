"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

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
  ArrowUp,
  Award,
  Bot,
  Check,
  CheckCircle2,
  GraduationCap,
  Info,
  Loader,
  RotateCcw,
  Smile,
  Sparkles,
  Trophy,
  X,
} from "@/components/icons";
import { metCount, rubricCriteria, signedPercent } from "@/lib/apex";
import { ApiError, createAssessment, submitAssessment } from "@/lib/api";
import { scorePct } from "@/lib/format";
import type { Assessment, Grading } from "@/lib/types";

function rubricNumber(rubric: Record<string, unknown> | null | undefined, key: string): number | null {
  if (!rubric) return null;
  const value = rubric[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function TeachNoviceStudio({ sessionId }: { sessionId: string }) {
  const { lastConfidence, setLastConfidence, setReceipt } = useFlow();
  const { session, error: sessionError, load } = useApexSession(sessionId);
  const { message: toast, show: showToast } = useApexToast();

  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [creating, setCreating] = useState(true);
  const [createError, setCreateError] = useState<string | null>(null);
  const [teacherTurns, setTeacherTurns] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [confidence, setConfidence] = useState(Math.round(lastConfidence * 100));
  const [sending, setSending] = useState(false);
  const [grading, setGrading] = useState<Grading | null>(null);
  const [revealed, setRevealed] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const createdRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const criteria = useMemo(() => rubricCriteria(grading?.rubric), [grading]);

  async function createPrompt() {
    setCreating(true);
    setCreateError(null);
    try {
      const created = await createAssessment(sessionId, "teach_back");
      setAssessment(created);
    } catch (err) {
      setCreateError(
        err instanceof ApiError
          ? `${err.message} (HTTP ${err.status})`
          : "Could not wake the Novice AI. Check the API on port 8000.",
      );
    } finally {
      setCreating(false);
    }
  }

  useEffect(() => {
    if (createdRef.current) return;
    createdRef.current = true;
    void createPrompt();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  useEffect(() => {
    if (!grading) return;
    setRevealed(0);
    let current = 0;
    const timer = window.setInterval(() => {
      current += 1;
      setRevealed(current);
      if (current >= 4) window.clearInterval(timer);
    }, 460);
    return () => window.clearInterval(timer);
  }, [grading]);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [teacherTurns, grading, sending, assessment]);

  async function sendTurn() {
    const text = input.trim();
    if (!text || sending) return;
    if (text.split(/\s+/).filter(Boolean).length < 8) {
      setError("Give the Novice AI at least a full sentence — eight words or more.");
      return;
    }

    const confidenceValue = Math.max(0, Math.min(1, confidence / 100));
    const accumulated = [...teacherTurns, text];
    setSending(true);
    setError(null);
    setLastConfidence(confidenceValue);

    try {
      let current = assessment;
      if (!current) {
        current = await createAssessment(sessionId, "teach_back");
      }
      const result = await submitAssessment(
        sessionId,
        current.id,
        accumulated.join("\n\n"),
        confidenceValue,
      );
      setTeacherTurns(accumulated);
      setInput("");
      setGrading(result);
      setAssessment(null);
      if (result.receipt) {
        setReceipt(result.receipt.id);
        showToast(`Receipt #${result.receipt.seq} minted for this teach-back`);
      } else {
        showToast("Teach-back graded");
      }
      inputRef.current?.focus();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The Novice AI could not grade that turn.");
    } finally {
      setSending(false);
    }
  }

  function startOver() {
    setTeacherTurns([]);
    setInput("");
    setGrading(null);
    setRevealed(0);
    setError(null);
    setAssessment(null);
    void createPrompt();
  }

  if (sessionError) {
    return (
      <div className="flex min-h-dvh flex-col bg-apex-surface">
        <ApexFlowHeader step="teach" />
        <main className="flex flex-1 items-center justify-center px-6 py-16">
          <div className="apex-shadow w-full max-w-md rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-7 text-center">
            <Info className="mx-auto h-9 w-9 text-apex-error" />
            <h1 className="mt-3 font-apex-headline text-apex-headline-md text-apex-on-surface">
              Teach-back unavailable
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

  const met = grading ? metCount(criteria) : 0;
  const receipt = grading?.receipt ?? null;
  const accumulatedWords = teacherTurns.join(" ").split(/\s+/).filter(Boolean).length;

  return (
    <div className="flex min-h-dvh flex-col bg-apex-surface text-apex-on-surface">
      <ApexFlowHeader
        step="teach"
        learnerName={session?.learner.display_name}
        conceptTitle={session?.concept.title}
        mastery={session?.mastery.composite ?? null}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <div className="animate-rise flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 font-apex-label text-apex-label-sm uppercase tracking-[0.16em] text-apex-secondary">
              <GraduationCap className="h-3.5 w-3.5" />
              Teach-back checkpoint
            </p>
            <h1 className="mt-2 text-balance font-apex-headline text-apex-display-md-mobile text-apex-on-surface sm:text-apex-display-md">
              Teach it to someone who knows nothing.
            </h1>
            <p className="mt-2 max-w-2xl font-apex-body text-apex-body-lg text-apex-on-surface-variant">
              The Novice AI has zero prior knowledge of {session?.concept.title ?? "this concept"}.
              Your accumulated explanation is graded on four checks that separate real
              understanding from recitation.
            </p>
          </div>
          <button
            type="button"
            onClick={startOver}
            disabled={sending}
            className="inline-flex items-center gap-1.5 rounded-apex-md border border-apex-outline-variant px-3 py-2 font-apex-label text-apex-label-md text-apex-on-surface-variant transition-colors hover:bg-apex-surface-low hover:text-apex-on-surface disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Start fresh
          </button>
        </div>

        <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section className="apex-shadow flex min-h-[620px] min-w-0 flex-col overflow-hidden rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest">
            <div className="flex items-center justify-between gap-3 border-b border-apex-outline-variant px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-apex-full bg-apex-secondary text-apex-on-secondary">
                  <Bot className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate font-apex-headline text-apex-title-md text-apex-on-surface">
                    Novice AI
                  </p>
                  <p className="truncate font-apex-body text-apex-label-sm text-apex-on-surface-variant">
                    Zero prior knowledge · listens literally
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-apex-full bg-apex-secondary-container px-2.5 py-1 font-apex-label text-apex-label-sm text-apex-on-secondary-container">
                Turn {teacherTurns.length + (grading ? 1 : 0)}
              </span>
            </div>

            <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto bg-apex-surface px-4 py-5">
              <div className="mx-auto flex max-w-2xl flex-col gap-4">
                <div className="rounded-apex-xl border border-dashed border-apex-secondary/25 bg-apex-secondary-container/40 p-4">
                  <p className="flex items-center gap-2 font-apex-label text-apex-label-lg text-apex-on-secondary-container">
                    <Sparkles className="h-4 w-4" />
                    {teacherTurns.length === 0
                      ? "Your first lesson starts here"
                      : "The Novice is still listening"}
                  </p>
                  <p className="mt-1 font-apex-body text-apex-body-md leading-relaxed text-apex-on-secondary-container/85">
                    Use an analogy, a worked example, and one boundary case. The rubric ticks as
                    the grader reads your explanation.
                  </p>
                </div>

                {creating ? (
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-apex-full bg-apex-secondary text-apex-on-secondary">
                      <Bot className="h-3.5 w-3.5" />
                    </span>
                    <div className="flex items-center gap-2 rounded-apex-lg rounded-bl-apex-sm border border-apex-outline-variant bg-apex-surface-lowest px-3.5 py-2.5">
                      <Loader className="h-3.5 w-3.5 text-apex-secondary" />
                      <span className="font-apex-body text-apex-body-md text-apex-on-surface-variant">
                        Waking the Novice AI…
                      </span>
                    </div>
                  </div>
                ) : createError ? (
                  <div className="rounded-apex-lg border border-apex-error/30 bg-apex-error-container p-4">
                    <p className="font-apex-body text-apex-body-md text-apex-on-error-container">
                      {createError}
                    </p>
                    <button
                      type="button"
                      onClick={() => void createPrompt()}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-apex-md bg-apex-on-error-container px-3 py-1.5 font-apex-label text-apex-label-md text-apex-on-error"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Try again
                    </button>
                  </div>
                ) : assessment ? (
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-apex-full bg-apex-secondary text-apex-on-secondary">
                      <Bot className="h-3.5 w-3.5" />
                    </span>
                    <div className="max-w-[88%] rounded-apex-lg rounded-bl-apex-sm border border-apex-secondary/20 bg-apex-secondary-container px-3.5 py-2.5">
                      <p className="font-apex-label text-apex-label-sm uppercase tracking-[0.12em] text-apex-on-secondary-container/80">
                        Novice AI
                      </p>
                      <p className="mt-1 text-pretty font-apex-body text-apex-body-lg text-apex-on-secondary-container">
                        {assessment.prompt}
                      </p>
                    </div>
                  </div>
                ) : null}

                {teacherTurns.map((turn, index) => (
                  <div key={index} className="flex justify-end">
                    <div className="max-w-[86%] rounded-apex-lg rounded-br-apex-sm bg-apex-primary-container px-3.5 py-2.5">
                      <p className="mb-1 text-right font-apex-label text-apex-label-sm uppercase tracking-[0.12em] text-apex-on-primary-container/75">
                        You · turn {index + 1}
                      </p>
                      <p className="whitespace-pre-wrap text-pretty font-apex-body text-apex-body-lg text-apex-on-primary-container">
                        {turn}
                      </p>
                    </div>
                  </div>
                ))}

                {sending && (
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-apex-full bg-apex-secondary text-apex-on-secondary">
                      <Bot className="h-3.5 w-3.5" />
                    </span>
                    <div className="rounded-apex-lg rounded-bl-apex-sm border border-apex-outline-variant bg-apex-surface-lowest px-3.5 py-2.5">
                      <p className="flex items-center gap-2 font-apex-body text-apex-body-md text-apex-on-surface-variant">
                        <Loader className="h-3.5 w-3.5 text-apex-secondary" />
                        Reading your explanation and checking the rubric…
                      </p>
                    </div>
                  </div>
                )}

                {grading && !sending && (
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-apex-full bg-apex-secondary text-apex-on-secondary">
                      <Bot className="h-3.5 w-3.5" />
                    </span>
                    <div className="max-w-[88%] rounded-apex-lg rounded-bl-apex-sm border border-apex-outline-variant bg-apex-surface-lowest px-3.5 py-2.5">
                      <p className="font-apex-label text-apex-label-sm uppercase tracking-[0.12em] text-apex-on-surface-variant">
                        Novice AI
                      </p>
                      <MarkdownMath
                        text={grading.feedback}
                        tone="light"
                        className="mt-1 text-pretty font-apex-body text-apex-body-md leading-relaxed text-apex-on-surface"
                      />
                      {grading.gaps.length > 0 && (
                        <p className="mt-2 flex items-start gap-1.5 rounded-apex-md bg-apex-tertiary-container px-2.5 py-2 font-apex-body text-apex-body-md text-apex-on-tertiary-container">
                          <Smile className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>
                            <strong className="font-semibold">I still don&apos;t get:</strong>{" "}
                            {grading.gaps[0]}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {error && (
                  <p className="rounded-apex-lg border border-apex-error/30 bg-apex-error-container px-3.5 py-2.5 font-apex-body text-apex-body-md text-apex-on-error-container">
                    {error}
                  </p>
                )}
              </div>
            </div>

            <div className="border-t border-apex-outline-variant bg-apex-surface-lowest p-3 sm:p-4">
              <div className="mb-2 rounded-apex-lg border border-apex-outline-variant bg-apex-surface-low px-3 py-2">
                <ApexConfidenceSlider
                  id="apex-teach-confidence"
                  value={confidence}
                  onChange={setConfidence}
                  disabled={sending}
                  label="How clear was that explanation?"
                  readout={confidence >= 60 ? "primary" : "tertiary"}
                />
              </div>

              <div className="rounded-apex-lg border border-apex-outline-variant bg-apex-surface-lowest focus-within:border-apex-secondary/40 focus-within:ring-2 focus-within:ring-apex-secondary/15">
                <textarea
                  ref={inputRef}
                  rows={4}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      void sendTurn();
                    }
                  }}
                  maxLength={8000}
                  placeholder="Explain it in your own words. Start with the why, then a worked example, then a case where it breaks."
                  aria-label="Teach the Novice AI"
                  className="max-h-56 min-h-[96px] w-full resize-y border-0 bg-transparent px-3.5 pt-3 font-apex-body text-apex-body-lg text-apex-on-surface outline-none placeholder:text-apex-on-surface-variant"
                />
                <div className="flex items-center gap-2 px-2.5 pb-2.5">
                  <ApexVoiceMic
                    disabled={sending}
                    onTranscript={(transcript) =>
                      setInput((previous) => (previous ? `${previous} ${transcript}` : transcript))
                    }
                    onError={(message) => showToast(message)}
                  />
                  <span className="hidden font-apex-body text-apex-label-sm text-apex-on-surface-variant sm:inline">
                    {accumulatedWords} words taught · Enter to send
                  </span>
                  <button
                    type="button"
                    onClick={() => void sendTurn()}
                    disabled={sending || input.trim().split(/\s+/).filter(Boolean).length < 8}
                    className={`ml-auto inline-flex items-center gap-1.5 rounded-apex-full px-3.5 py-2 font-apex-label text-apex-label-md transition-colors ${
                      !sending && input.trim().split(/\s+/).filter(Boolean).length >= 8
                        ? "bg-apex-secondary text-apex-on-secondary hover:opacity-90"
                        : "cursor-not-allowed bg-apex-surface-high text-apex-on-surface-variant"
                    }`}
                  >
                    {sending ? <Loader className="h-3.5 w-3.5" /> : <ArrowUp className="h-3.5 w-3.5" />}
                    Send lesson
                  </button>
                </div>
              </div>
              <p className="mt-1.5 font-apex-body text-apex-label-sm text-apex-on-surface-variant">
                Each turn is graded against everything you have taught so far.
              </p>
            </div>
          </section>

          <aside className="flex flex-col gap-4">
            <section className="apex-shadow rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-apex-headline text-apex-title-md text-apex-on-surface">
                  Novice comprehension
                </h2>
                <span
                  className={`rounded-apex-full px-2 py-0.5 font-apex-mono text-apex-label-sm tabular-nums ${
                    grading
                      ? met === 4
                        ? "bg-apex-primary-container text-apex-on-primary-container"
                        : "bg-apex-tertiary-container text-apex-on-tertiary-container"
                      : "bg-apex-surface-low text-apex-on-surface-variant"
                  }`}
                >
                  {grading ? `${met}/4 met` : "awaiting lesson"}
                </span>
              </div>

              <div className="mt-3 flex flex-col gap-2">
                {criteria.map((criterion, index) => {
                  const checked = Boolean(grading) && index < revealed;
                  const isChecking = Boolean(grading) && index >= revealed;
                  const score = grading ? rubricNumber(grading.rubric, scoreKeyFor(criterion.key)) : null;
                  return (
                    <div
                      key={criterion.key}
                      className={`rounded-apex-lg border p-3 transition-colors ${
                        checked
                          ? criterion.met
                            ? "border-apex-primary/30 bg-apex-primary-container/50"
                            : "border-apex-tertiary/30 bg-apex-tertiary-container/40"
                          : "border-apex-outline-variant bg-apex-surface-lowest"
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-apex-full ${
                            isChecking
                              ? "bg-apex-secondary-container text-apex-secondary"
                              : checked
                                ? criterion.met
                                  ? "bg-apex-primary text-apex-on-primary"
                                  : "bg-apex-tertiary text-apex-on-tertiary"
                                : "bg-apex-surface-high text-apex-on-surface-variant"
                          }`}
                        >
                          {isChecking ? (
                            <Loader className="h-3 w-3" />
                          ) : checked ? (
                            criterion.met ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <X className="h-3 w-3" />
                            )
                          ) : (
                            <span className="h-1.5 w-1.5 rounded-apex-full bg-apex-outline" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-apex-label text-apex-label-lg text-apex-on-surface">
                              {criterion.label}
                            </span>
                            {checked && (
                              <span className="font-apex-mono text-apex-label-sm tabular-nums text-apex-on-surface-variant">
                                {score == null ? "—" : scorePct(score)}
                              </span>
                            )}
                          </div>
                          <p className="font-apex-body text-apex-label-sm leading-relaxed text-apex-on-surface-variant">
                            {criterion.description}
                          </p>
                          {checked && (
                            <div className="mt-1.5 h-1.5 overflow-hidden rounded-apex-full bg-apex-surface-high">
                              <span
                                className={`block h-full rounded-apex-full ${
                                  criterion.met ? "bg-apex-primary" : "bg-apex-tertiary"
                                }`}
                                style={{ width: score == null ? "0%" : scorePct(score) }}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {grading && revealed >= 4 && (
                <div className="animate-rise mt-3 rounded-apex-lg bg-apex-surface-low p-3">
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <p className="font-apex-label text-apex-label-sm uppercase tracking-[0.14em] text-apex-on-surface-variant">
                        Teach-back score
                      </p>
                      <p className="font-apex-headline text-2xl tabular-nums text-apex-on-surface">
                        {Math.round(grading.score)}
                        <span className="font-apex-body text-apex-label-md text-apex-on-surface-variant">
                          /100
                        </span>
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-apex-label text-apex-label-sm uppercase tracking-[0.14em] text-apex-on-surface-variant">
                        Hake gain
                      </p>
                      <p className="font-apex-mono text-apex-label-lg tabular-nums text-apex-primary">
                        {signedPercent(grading.hake_gain)}
                      </p>
                    </div>
                  </div>

                  {receipt && (
                    <Link
                      href={`/learn/${sessionId}/receipt/${receipt.id}`}
                      className="mt-3 flex items-center justify-between gap-2 rounded-apex-md bg-apex-primary px-3.5 py-2.5 font-apex-label text-apex-label-lg text-apex-on-primary transition-colors hover:bg-apex-on-primary-container"
                    >
                      <span className="flex items-center gap-2">
                        <Trophy className="h-4 w-4" />
                        Receipt #{receipt.seq}
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  )}

                  <button
                    type="button"
                    onClick={() => inputRef.current?.focus()}
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-apex-md border border-apex-secondary/30 bg-apex-secondary-container px-3 py-2 font-apex-label text-apex-label-md text-apex-on-secondary-container transition-colors hover:border-apex-secondary/60"
                  >
                    <Award className="h-3.5 w-3.5" />
                    Answer the Novice&apos;s follow-up
                  </button>
                </div>
              )}
            </section>

            <section className="rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-4">
              <h2 className="flex items-center gap-2 font-apex-headline text-apex-title-md text-apex-on-surface">
                <CheckCircle2 className="h-4 w-4 text-apex-primary" />
                The four checks
              </h2>
              <ul className="mt-2 space-y-2">
                <li className="flex gap-2 font-apex-body text-apex-body-md leading-relaxed text-apex-on-surface-variant">
                  <span className="font-apex-mono text-apex-primary">01</span>
                  Explain the cause, not just the rule.
                </li>
                <li className="flex gap-2 font-apex-body text-apex-body-md leading-relaxed text-apex-on-surface-variant">
                  <span className="font-apex-mono text-apex-primary">02</span>
                  Use a concrete analogy a beginner can hold.
                </li>
                <li className="flex gap-2 font-apex-body text-apex-body-md leading-relaxed text-apex-on-surface-variant">
                  <span className="font-apex-mono text-apex-primary">03</span>
                  Name an edge case where it stops working.
                </li>
                <li className="flex gap-2 font-apex-body text-apex-body-md leading-relaxed text-apex-on-surface-variant">
                  <span className="font-apex-mono text-apex-primary">04</span>
                  Avoid defining a term with itself.
                </li>
              </ul>
            </section>

            <Link
              href={`/learn/${sessionId}`}
              className="inline-flex items-center justify-center gap-1.5 rounded-apex-md px-3 py-2 font-apex-label text-apex-label-md text-apex-on-surface-variant transition-colors hover:bg-apex-surface-low hover:text-apex-on-surface"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to the studio
            </Link>
          </aside>
        </div>
      </main>

      <ApexToast message={toast} />
    </div>
  );
}

function scoreKeyFor(key: string): string {
  switch (key) {
    case "causal":
      return "reasoning";
    case "intuition":
      return "clarity";
    case "boundary":
      return "transfer";
    default:
      return "accuracy";
  }
}
