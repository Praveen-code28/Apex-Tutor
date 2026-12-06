"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { ApexConfidenceSlider } from "@/components/apex/ApexConfidenceSlider";
import { ApexToast, useApexToast } from "@/components/apex/ApexToast";
import { useFlow, type DiagnosticRecord } from "@/components/apex/FlowProvider";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Compass,
  Info,
  Loader,
  Target,
  User,
} from "@/components/icons";
import { ApiError, createSession, listConcepts } from "@/lib/api";
import { getProbeQuestions, resolveConcept } from "@/lib/apex";
import type { Concept } from "@/lib/types";

const FALLBACK_CONCEPT: Concept = {
  id: "fallback",
  slug: "arithmetic_progressions",
  title: "Arithmetic Progressions",
  subject: "mathematics",
  grade: 10,
  chapter: "Chapter 5",
  description:
    "Common difference, the nth term, and the sum of the first n terms of an arithmetic progression.",
  difficulty: 0.48,
};

interface LocalAnswer {
  choice: string;
  confidence: number;
  touched: boolean;
}

export function PreDiagnosticView() {
  const router = useRouter();
  const { setDiagnostic, setSession } = useFlow();
  const { message: toast, show: showToast } = useApexToast();

  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [conceptsFailed, setConceptsFailed] = useState(false);
  const [goal, setGoal] = useState("Master Arithmetic Progressions");
  const [name, setName] = useState("");
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, LocalAnswer>>({});
  const [confidence, setConfidence] = useState(50);
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const probeRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let alive = true;
    listConcepts()
      .then((rows) => {
        if (alive) setConcepts(rows);
      })
      .catch(() => {
        if (alive) setConceptsFailed(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const concept = useMemo(() => resolveConcept(concepts, goal), [concepts, goal]);
  const activeConcept = concept ?? FALLBACK_CONCEPT;
  const probes = useMemo(() => getProbeQuestions(activeConcept), [activeConcept]);
  const probe = probes[Math.min(step, probes.length - 1)];
  const answer = probe ? answers[probe.id] : undefined;
  const canAdvance = Boolean(answer?.choice) && Boolean(answer?.touched) && !pending;
  const isLast = step === probes.length - 1;

  function selectChoice(choiceId: string) {
    if (!probe) return;
    setAnswers((previous) => ({
      ...previous,
      [probe.id]: {
        choice: choiceId,
        confidence: previous[probe.id]?.confidence ?? confidence,
        touched: previous[probe.id]?.touched ?? touched,
      },
    }));
  }

  function changeConfidence(value: number) {
    if (!probe) return;
    setConfidence(value);
    setTouched(true);
    setAnswers((previous) => ({
      ...previous,
      [probe.id]: {
        choice: previous[probe.id]?.choice ?? "",
        confidence: value,
        touched: true,
      },
    }));
  }

  function goBack() {
    if (step === 0) return;
    const nextStep = step - 1;
    const nextProbe = probes[nextStep];
    setStep(nextStep);
    setConfidence(answers[nextProbe.id]?.confidence ?? 50);
    setTouched(answers[nextProbe.id]?.touched ?? false);
    setError(null);
  }

  function goForward() {
    if (!canAdvance) return;
    if (!isLast) {
      const nextProbe = probes[step + 1];
      setStep((current) => current + 1);
      setConfidence(answers[nextProbe.id]?.confidence ?? 50);
      setTouched(answers[nextProbe.id]?.touched ?? false);
      setError(null);
      return;
    }
    void submit();
  }

  async function submit() {
    if (!name.trim()) {
      setError("Add your name so the proof-of-learning receipt has an owner.");
      return;
    }
    if (!goal.trim()) {
      setError("Tell the tutor what you want to master.");
      return;
    }

    setPending(true);
    setError(null);
    try {
      const record: DiagnosticRecord = {
        goal: goal.trim(),
        conceptSlug: activeConcept.slug,
        conceptTitle: activeConcept.title,
        learnerName: name.trim(),
        confidence:
          probes.reduce((sum, item) => sum + (answers[item.id]?.confidence ?? 50), 0) /
          probes.length /
          100,
        answers: Object.fromEntries(
          probes.map((item) => [
            item.id,
            {
              choice: answers[item.id]?.choice ?? "",
              confidence: (answers[item.id]?.confidence ?? 50) / 100,
            },
          ]),
        ),
      };

      const session = await createSession({
        concept_slug: activeConcept.slug,
        learner_name: name.trim(),
        mode: "guided",
        confidence: record.confidence,
      });
      setDiagnostic(record);
      setSession(session.id);
      router.push(`/learn/${session.id}`);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? `${err.message} (HTTP ${err.status})`
          : "Could not open the studio. Is the API running on port 8000?",
      );
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-apex-surface text-apex-on-surface">
      <header className="flex w-full items-center justify-between border-b border-apex-outline-variant bg-apex-surface-lowest px-5 py-4 sm:px-6">
        <button
          type="button"
          onClick={() => router.push("/")}
          className="flex items-center gap-2.5 text-left"
          aria-label="Apex Tutor home"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-apex-md bg-apex-primary text-apex-on-primary shadow-sm">
            <Compass className="h-4 w-4" />
          </span>
          <span className="font-apex-headline text-apex-title-md text-apex-on-surface">
            Apex Tutor
          </span>
        </button>
        <span className="rounded-apex-full bg-apex-secondary-container px-3 py-1 font-apex-label text-apex-label-md text-apex-secondary">
          Calibration &amp; Entry
        </span>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:px-8">
        <div className="flex w-full max-w-2xl flex-col gap-6">
          <section
            aria-label="Learning goal"
            className="apex-shadow flex flex-col gap-4 rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-6"
          >
            <div className="flex flex-col gap-1">
              <h1 className="text-balance font-apex-headline text-apex-headline-lg text-apex-on-surface">
                What do you want to master today?
              </h1>
              <p className="font-apex-body text-apex-body-md text-apex-on-surface-variant">
                We&apos;ll run a quick 3-question probe to map your starting intuition — no grades,
                no pressure.
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <label htmlFor="apex-goal-input" className="sr-only">
                Learning goal
              </label>
              <div className="flex flex-1 items-center gap-2.5 rounded-apex-lg border border-apex-outline-variant bg-apex-surface-low px-4 py-2.5">
                <Target className="h-4 w-4 shrink-0 text-apex-primary" />
                <input
                  id="apex-goal-input"
                  type="text"
                  list="apex-concept-options"
                  value={goal}
                  onChange={(event) => setGoal(event.target.value)}
                  placeholder="Master Arithmetic Progressions"
                  className="w-full border-0 bg-transparent p-0 font-apex-body text-apex-body-lg text-apex-on-surface outline-none placeholder:text-apex-on-surface-variant focus:ring-0"
                />
                <datalist id="apex-concept-options">
                  {concepts.map((item) => (
                    <option key={item.id} value={`Master ${item.title}`} />
                  ))}
                </datalist>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!goal.trim()) {
                    showToast("Type a goal first.");
                    return;
                  }
                  showToast(`Goal set · ${activeConcept.title}`);
                  probeRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className="whitespace-nowrap rounded-apex-lg bg-apex-primary-container px-5 py-2.5 font-apex-label text-apex-label-lg text-apex-on-primary-container transition-colors hover:bg-apex-surface-container"
              >
                Set Goal
              </button>
            </div>

            <label htmlFor="apex-learner-name" className="sr-only">
              Learner name
            </label>
            <div className="flex items-center gap-2.5 rounded-apex-lg border border-apex-outline-variant bg-apex-surface-low px-4 py-2.5">
              <User className="h-4 w-4 shrink-0 text-apex-primary" />
              <input
                id="apex-learner-name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Your name (it appears on the proof receipt)"
                maxLength={120}
                className="w-full border-0 bg-transparent p-0 font-apex-body text-apex-body-lg text-apex-on-surface outline-none placeholder:text-apex-on-surface-variant focus:ring-0"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-apex-label text-apex-label-md text-apex-on-surface-variant">
                <BookOpen className="h-3.5 w-3.5 text-apex-primary" />
                Resolves to <strong className="font-semibold text-apex-on-surface">{activeConcept.title}</strong>
              </span>
              {conceptsFailed && (
                <span className="font-apex-label text-apex-label-md text-apex-error">
                  Curriculum API unreachable — using the fallback concept.
                </span>
              )}
            </div>
          </section>

          <section
            id="apex-probe"
            ref={probeRef}
            aria-label="Diagnostic probe"
            className="apex-shadow flex flex-col gap-6 rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-apex-outline-variant pb-4">
              <div className="flex items-center gap-2">
                <span className="rounded-apex-full bg-apex-primary px-2.5 py-0.5 font-apex-label text-apex-label-md tabular-nums text-apex-on-primary">
                  Probe {step + 1} of {probes.length}
                </span>
                <span className="font-apex-label text-apex-label-md text-apex-on-surface-variant">
                  {activeConcept.title} intuition
                </span>
              </div>

              <div className="flex items-center gap-2" aria-label="Probe steps">
                {probes.map((item, index) => (
                  <span
                    key={item.id}
                    className={`h-2 w-6 rounded-apex-full ${
                      index <= step ? "bg-apex-primary" : "bg-apex-surface-high"
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-4">
              <h2 className="text-balance font-apex-headline text-apex-headline-md text-apex-on-surface">
                {probe?.prompt}
              </h2>

              {probe?.formula && (
                <div className="w-fit rounded-apex-md border border-apex-outline-variant bg-apex-secondary-container px-4 py-2.5">
                  <code className="font-apex-mono text-apex-mono-md tabular-nums text-apex-on-secondary-container">
                    {probe.formula}
                  </code>
                </div>
              )}

              <div className="flex flex-col gap-2.5" role="radiogroup" aria-label="Diagnostic choices">
                {probe?.choices.map((choice) => {
                  const selected = answer?.choice === choice.id;
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => selectChoice(choice.id)}
                      className={`flex w-full items-center justify-between gap-3 rounded-apex-lg px-4 py-3.5 text-left transition-colors ${
                        selected
                          ? "border-2 border-apex-primary bg-apex-primary-container"
                          : "border border-apex-outline-variant bg-apex-surface-low hover:bg-apex-surface-container"
                      }`}
                    >
                      <span
                        className={`font-apex-body text-apex-body-lg ${
                          selected ? "text-apex-on-primary-container" : "text-apex-on-surface"
                        }`}
                      >
                        {choice.label}
                      </span>
                      <span
                        className={`font-apex-mono text-apex-label-md ${
                          selected
                            ? "text-apex-on-primary-container"
                            : "text-apex-on-surface-variant"
                        }`}
                      >
                        {choice.id.toUpperCase()}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {step < probes.length - 1 && (
              <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                {probes.slice(step + 1, step + 3).map((next, index) => (
                  <div
                    key={next.id}
                    className="flex items-center gap-2.5 rounded-apex-md border border-apex-outline-variant bg-apex-surface-low px-3.5 py-2.5"
                  >
                    <span className="font-apex-mono text-apex-label-md tabular-nums text-apex-on-surface-variant">
                      Q{step + index + 2}
                    </span>
                    <span className="truncate font-apex-body text-apex-body-md text-apex-on-surface-variant">
                      {next.prompt}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-col gap-3 rounded-apex-xl border border-apex-outline-variant bg-apex-surface-low p-4">
              <ApexConfidenceSlider
                id="apex-diagnostic-confidence"
                value={confidence}
                onChange={changeConfidence}
                readout={touched ? "primary" : "tertiary"}
                label="Confidence Slider — How sure are you?"
              />

              {!touched && (
                <p className="flex items-center gap-1.5 font-apex-body text-apex-body-md text-apex-on-tertiary-container">
                  <Info className="h-4 w-4 shrink-0 text-apex-tertiary" />
                  Move the slider to record your confidence before continuing.
                </p>
              )}
            </div>

            {error && (
              <p className="rounded-apex-lg border border-apex-error/30 bg-apex-error-container px-3.5 py-2.5 font-apex-body text-apex-body-md text-apex-on-error-container">
                {error}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={goBack}
                disabled={step === 0 || pending}
                className="inline-flex items-center gap-2 rounded-apex-md px-3 py-2 font-apex-label text-apex-label-lg text-apex-on-surface-variant transition-colors hover:bg-apex-surface-low disabled:pointer-events-none disabled:opacity-40"
              >
                <ArrowLeft className="h-4 w-4" />
                Previous
              </button>

              <button
                type="button"
                onClick={goForward}
                disabled={!canAdvance}
                className={`inline-flex items-center justify-center gap-2 rounded-apex-md px-6 py-3 font-apex-label text-apex-label-lg transition-colors ${
                  canAdvance
                    ? "bg-apex-primary text-apex-on-primary hover:bg-apex-on-primary-container"
                    : "cursor-not-allowed bg-apex-surface-high text-apex-on-surface-variant"
                }`}
              >
                {pending ? (
                  <>
                    Mapping your start <Loader className="h-4 w-4" />
                  </>
                ) : (
                  <>
                    {isLast ? "Enter the studio" : "Next probe"}
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          </section>
        </div>
      </main>

      <ApexToast message={toast} />
    </div>
  );
}
