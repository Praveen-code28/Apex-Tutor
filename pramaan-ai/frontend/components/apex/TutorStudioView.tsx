"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { ApexConfidenceSlider } from "@/components/apex/ApexConfidenceSlider";
import { ApexFlowHeader } from "@/components/apex/ApexFlowHeader";
import { ApexToast, useApexToast } from "@/components/apex/ApexToast";
import { ApexVoiceMic } from "@/components/apex/ApexVoiceMic";
import { KnowledgeGraphModal } from "@/components/apex/KnowledgeGraphModal";
import { RichText } from "@/components/apex/RichText";
import { useApexSession } from "@/components/apex/useApexSession";
import { useFlow } from "@/components/apex/FlowProvider";
import {
  ArrowUp,
  Award,
  Bot,
  CalendarClock,
  Check,
  CheckCircle2,
  Gauge,
  GitBranch,
  Info,
  ListTree,
  Loader,
  Lock,
  Sparkles,
  Target,
  Zap,
} from "@/components/icons";
import { orderGraphNodes, percent, stepperWindow, toneOf } from "@/lib/apex";
import { formatRelative, pct } from "@/lib/format";
import { readTutorStream } from "@/lib/sse";
import type { Citation, Mastery, StreamEvent, Turn } from "@/lib/types";

interface ChatMessage {
  id: string;
  role: "learner" | "assistant";
  agent: string | null;
  content: string;
  citations?: Citation[];
  confidence?: number | null;
}

const AGENT_LABEL: Record<string, string> = {
  tutor: "Tutor",
  socratic: "Socratic coach",
  diagnostic: "Diagnostic",
  assessment: "Assessment",
  motivation: "Motivation",
  analytics: "Analytics",
  triage: "Triage",
  critic: "Critic",
};

const NODE_LABEL: Record<string, string> = {
  triage: "triage",
  socratic: "socratic",
  tutor: "tutor",
  critic: "critic",
  motivation: "motivation",
  analytics: "analytics",
};

const QUICK_PROMPTS = [
  "Explain the idea in plain language.",
  "Give me the smallest next hint.",
  "Check my reasoning step by step.",
  "Why does this rule actually work?",
];

function fromTurns(turns: Turn[]): ChatMessage[] {
  return turns
    .filter((turn) => turn.role === "learner" || turn.role === "assistant")
    .map((turn) => ({
      id: turn.id,
      role: turn.role as "learner" | "assistant",
      agent: turn.agent,
      content: turn.content,
      confidence:
        typeof turn.metadata?.confidence === "number"
          ? (turn.metadata.confidence as number)
          : null,
      citations: Array.isArray(turn.metadata?.citations)
        ? (turn.metadata.citations as Citation[])
        : undefined,
    }));
}

function MasteryRing({ value }: { value: number }) {
  const size = 132;
  const stroke = 10;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(1, value));
  const offset = circumference * (1 - clamped);

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#e7e5e4"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#005d42"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 700ms cubic-bezier(0.22,1,0.36,1)" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-apex-headline text-3xl leading-none tabular-nums text-apex-on-surface">
          {Math.round(clamped * 100)}%
        </span>
        <span className="mt-1 font-apex-label text-apex-label-sm uppercase tracking-[0.14em] text-apex-on-surface-variant">
          mastery
        </span>
      </div>
    </div>
  );
}

export function TutorStudioView({ sessionId }: { sessionId: string }) {
  const { diagnostic, lastConfidence, setLastConfidence, setSession: setFlowSession } = useFlow();
  const { session, graph, error, loading, load, refreshGraph, setSession } =
    useApexSession(sessionId);
  const { message: toast, show: showToast } = useApexToast();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [confidence, setConfidence] = useState(Math.round(lastConfidence * 100));
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [pipeline, setPipeline] = useState<Record<string, "start" | "end">>({});
  const [citations, setCitations] = useState<Citation[]>([]);
  const [critique, setCritique] = useState<{ leaked: boolean; attempts?: number } | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [graphOpen, setGraphOpen] = useState(false);

  const draftRef = useRef("");
  const citationsRef = useRef<Citation[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setFlowSession(sessionId);
  }, [sessionId, setFlowSession]);

  useEffect(() => {
    if (!session) return;
    setMessages(fromTurns(session.turns));
    // Only re-seed when the session identity changes; live turns are appended locally.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id]);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [messages, draft, busy]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const ordered = useMemo(() => orderGraphNodes(graph), [graph]);
  const windowNodes = useMemo(
    () => stepperWindow(ordered, session?.concept.id, 6),
    [ordered, session?.concept.id],
  );

  const mastery = session?.mastery;
  const brier = mastery?.brier ?? null;
  const calibration = brier == null ? null : Math.max(0, Math.min(1, 1 - brier));

  async function sendMessage(raw?: string) {
    const text = (raw ?? input).trim();
    if (!text || busy) return;

    const confidenceValue = Math.max(0, Math.min(1, confidence / 100));
    setInput("");
    setChatError(null);
    setBusy(true);
    setDraft("");
    setPipeline({});
    setCitations([]);
    citationsRef.current = [];
    setCritique(null);
    draftRef.current = "";
    setLastConfidence(confidenceValue);

    setMessages((previous) => [
      ...previous,
      {
        id: `learner-${Date.now()}`,
        role: "learner",
        agent: null,
        content: text,
        confidence: confidenceValue,
      },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;
    let finalized = false;

    const finish = (content: string, agent = "tutor") => {
      if (!content.trim()) return;
      finalized = true;
      setMessages((previous) => [
        ...previous,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          agent,
          content: content.trim(),
          citations: citationsRef.current,
        },
      ]);
    };

    try {
      await readTutorStream(
        sessionId,
        { message: text, confidence: confidenceValue, intent: "auto" },
        {
          onEvent: (event: StreamEvent) => {
            switch (event.type) {
              case "token":
                draftRef.current += event.text;
                setDraft(draftRef.current);
                break;
              case "node":
                setPipeline((previous) => ({
                  ...previous,
                  [String(event.node)]: event.status,
                }));
                break;
              case "citations":
                citationsRef.current = event.items ?? [];
                setCitations(event.items ?? []);
                break;
              case "critique":
                setCritique({ leaked: Boolean(event.leaked), attempts: event.attempts });
                break;
              case "done": {
                const nextMastery = event.final.mastery as Mastery | null;
                if (nextMastery) {
                  setSession((previous) =>
                    previous ? { ...previous, mastery: nextMastery } : previous,
                  );
                }
                finish(draftRef.current, event.final.intent ?? "tutor");
                setDraft("");
                draftRef.current = "";
                void refreshGraph();
                break;
              }
              case "error":
                setChatError(event.message);
                break;
              default:
                break;
            }
          },
        },
        controller.signal,
      );
      if (!finalized && draftRef.current.trim()) {
        finish(draftRef.current);
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setChatError((err as Error).message || "The tutor stream failed.");
      }
    } finally {
      setBusy(false);
      setDraft("");
      draftRef.current = "";
      abortRef.current = null;
      inputRef.current?.focus();
    }
  }

  if (error) {
    return (
      <div className="flex min-h-dvh flex-col bg-apex-surface">
        <ApexFlowHeader step="studio" />
        <main className="flex flex-1 items-center justify-center px-6 py-16">
          <div className="apex-shadow w-full max-w-md rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-7 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-apex-full bg-apex-error-container text-apex-on-error-container">
              <Info className="h-5 w-5" />
            </span>
            <h1 className="mt-4 font-apex-headline text-apex-headline-md text-apex-on-surface">
              Studio unavailable
            </h1>
            <p className="mt-2 font-apex-body text-apex-body-md text-apex-on-surface-variant">{error}</p>
            <div className="mt-5 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => void load()}
                className="rounded-apex-md bg-apex-primary px-4 py-2 font-apex-label text-apex-label-lg text-apex-on-primary"
              >
                Retry
              </button>
              <Link
                href="/learn"
                className="rounded-apex-md border border-apex-outline-variant px-4 py-2 font-apex-label text-apex-label-lg text-apex-on-surface"
              >
                Back to calibration
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (loading || !session) {
    return (
      <div className="flex min-h-dvh flex-col bg-apex-surface">
        <ApexFlowHeader step="studio" />
        <main className="flex flex-1 items-center justify-center">
          <div className="flex flex-col items-center gap-3 text-apex-on-surface-variant">
            <Loader className="h-6 w-6 text-apex-primary" />
            <p className="font-apex-label text-apex-label-md uppercase tracking-[0.14em]">
              Opening your studio
            </p>
          </div>
        </main>
      </div>
    );
  }

  const pipelineNodes = Object.keys(pipeline);
  const currentNode = graph?.nodes.find((node) => node.id === session.concept.id) ?? null;
  const currentTone = currentNode ? toneOf(currentNode) : "active";

  return (
    <div className="flex min-h-dvh flex-col bg-apex-surface text-apex-on-surface">
      <ApexFlowHeader
        step="studio"
        learnerName={session.learner.display_name}
        conceptTitle={session.concept.title}
        mastery={session.mastery.composite}
      >
        <button
          type="button"
          onClick={() => setGraphOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-apex-full border border-apex-outline-variant bg-apex-surface-lowest px-3 py-1.5 font-apex-label text-apex-label-md text-apex-on-surface transition-colors hover:border-apex-secondary/40 hover:text-apex-secondary"
        >
          <ListTree className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Graph</span>
        </button>
      </ApexFlowHeader>

      <main className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-4 px-4 py-4 sm:px-6 lg:grid lg:h-[calc(100dvh-65px)] lg:grid-cols-[286px_minmax(0,1fr)_330px] lg:items-stretch lg:gap-5 lg:py-5">
        {/* Curriculum stepper */}
        <aside className="order-3 flex min-h-0 flex-col gap-4 lg:order-1 lg:overflow-y-auto lg:pr-0.5">
          <section className="apex-shadow rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-apex-headline text-apex-title-md text-apex-on-surface">
                <GitBranch className="h-4 w-4 text-apex-secondary" />
                Learning path
              </h2>
              <span className="rounded-apex-full bg-apex-surface-low px-2 py-0.5 font-apex-mono text-apex-label-sm tabular-nums text-apex-on-surface-variant">
                {graph?.nodes.length ?? 0}
              </span>
            </div>
            <p className="mt-1 font-apex-body text-apex-body-md text-apex-on-surface-variant">
              Prerequisites unlock in order. Mastery is mapped live from RT-BKT.
            </p>

            <div className="mt-3 flex flex-col gap-1">
              {windowNodes.map((node) => {
                const tone = toneOf(node);
                const current = node.id === session.concept.id || node.is_current;
                const mastered = tone === "mastered";
                const locked = tone === "locked" && !current;
                return (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => setGraphOpen(true)}
                    className={`flex w-full items-center gap-2.5 rounded-apex-lg border px-2.5 py-2 text-left transition-colors ${
                      current
                        ? "border-apex-secondary/35 bg-apex-secondary-container"
                        : "border-transparent hover:bg-apex-surface-low"
                    }`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-apex-full ${
                        current
                          ? "bg-apex-secondary text-apex-on-secondary"
                          : mastered
                            ? "bg-apex-primary-container text-apex-primary"
                            : locked
                              ? "bg-apex-surface-high text-apex-on-surface-variant"
                              : "bg-apex-surface-low text-apex-on-surface-variant"
                      }`}
                    >
                      {current ? (
                        <Zap className="h-3 w-3" />
                      ) : mastered ? (
                        <Check className="h-3 w-3" />
                      ) : locked ? (
                        <Lock className="h-3 w-3" />
                      ) : (
                        <span className="h-1.5 w-1.5 rounded-apex-full bg-apex-outline" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate font-apex-label text-apex-label-lg ${
                          current ? "text-apex-on-secondary-container" : "text-apex-on-surface"
                        } ${locked ? "opacity-70" : ""}`}
                      >
                        {node.title}
                      </span>
                      <span className="block font-apex-body text-apex-label-sm text-apex-on-surface-variant">
                        {current ? "Currently learning" : mastered ? "Mastered" : locked ? "Locked" : "Ready"}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 font-apex-mono text-apex-label-sm tabular-nums ${
                        mastered ? "text-apex-primary" : "text-apex-on-surface-variant"
                      }`}
                    >
                      {Math.round(node.mastery * 100)}%
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setGraphOpen(true)}
              className="mt-3 flex w-full items-center justify-between gap-2 rounded-apex-lg border border-apex-outline-variant bg-apex-surface-low px-3 py-2 font-apex-label text-apex-label-md text-apex-on-surface-variant transition-colors hover:border-apex-secondary/40 hover:text-apex-secondary"
            >
              <span className="flex items-center gap-2">
                <ListTree className="h-3.5 w-3.5" />
                Open knowledge graph
              </span>
              <span className="font-apex-mono text-apex-label-sm">↗</span>
            </button>
          </section>

          {diagnostic && (
            <section className="rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-4">
              <h3 className="flex items-center gap-2 font-apex-headline text-apex-title-md text-apex-on-surface">
                <Target className="h-4 w-4 text-apex-tertiary" />
                Calibration
              </h3>
              <p className="mt-1.5 font-apex-body text-apex-body-md text-apex-on-surface-variant">
                {diagnostic.goal}
              </p>
              <dl className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-apex-md bg-apex-surface-low px-2.5 py-2">
                  <dt className="font-apex-label text-apex-label-sm uppercase tracking-wide text-apex-on-surface-variant">
                    Probes
                  </dt>
                  <dd className="font-apex-mono text-apex-label-lg text-apex-on-surface">
                    {Object.keys(diagnostic.answers).length}
                  </dd>
                </div>
                <div className="rounded-apex-md bg-apex-surface-low px-2.5 py-2">
                  <dt className="font-apex-label text-apex-label-sm uppercase tracking-wide text-apex-on-surface-variant">
                    Start confidence
                  </dt>
                  <dd className="font-apex-mono text-apex-label-lg text-apex-on-surface">
                    {percent(diagnostic.confidence)}
                  </dd>
                </div>
              </dl>
            </section>
          )}
        </aside>

        {/* Tutor room */}
        <section className="order-1 flex min-h-[560px] min-w-0 flex-col overflow-hidden rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest apex-shadow lg:order-2 lg:min-h-0">
          <div className="flex items-center justify-between gap-3 border-b border-apex-outline-variant px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-apex-full bg-apex-primary-soft opacity-50" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-apex-full bg-apex-primary" />
              </span>
              <div className="min-w-0">
                <h1 className="truncate font-apex-headline text-apex-title-md text-apex-on-surface">
                  {session.concept.title}
                </h1>
                <p className="truncate font-apex-body text-apex-label-sm text-apex-on-surface-variant">
                  {session.learner.display_name} · {session.concept.chapter ?? "Mathematics"} · Socratic tutor
                </p>
              </div>
            </div>
            <span className="hidden shrink-0 rounded-apex-full bg-apex-secondary-container px-2.5 py-1 font-apex-label text-apex-label-sm text-apex-on-secondary-container sm:inline">
              {currentTone === "mastered" ? "Mastered" : "In session"}
            </span>
          </div>

          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto bg-apex-surface px-4 py-5">
            <div className="mx-auto flex max-w-2xl flex-col gap-4">
              {messages.length === 0 && !draft && (
                <div className="rounded-apex-xl border border-dashed border-apex-outline-variant bg-apex-surface-lowest p-5">
                  <p className="flex items-center gap-2 font-apex-headline text-apex-title-md text-apex-on-surface">
                    <Sparkles className="h-4 w-4 text-apex-primary" />
                    Start from what you remember
                  </p>
                  <p className="mt-1.5 font-apex-body text-apex-body-md text-apex-on-surface-variant">
                    The tutor will not hand you the answer. It finds the weakest step and asks the
                    smallest useful question. Pick a prompt below to begin.
                  </p>
                </div>
              )}

              {messages.map((message) => (
                <article
                  key={message.id}
                  className={`flex gap-2.5 ${message.role === "learner" ? "justify-end" : "justify-start"}`}
                >
                  {message.role === "assistant" && (
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-apex-full bg-apex-primary-container text-apex-primary">
                      <Sparkles className="h-3.5 w-3.5" />
                    </span>
                  )}
                  <div
                    className={`max-w-[86%] rounded-apex-lg px-3.5 py-2.5 ${
                      message.role === "learner"
                        ? "rounded-br-apex-sm bg-apex-secondary-container"
                        : "rounded-bl-apex-sm border border-apex-outline-variant bg-apex-surface-lowest"
                    }`}
                  >
                    {message.role === "assistant" ? (
                      <>
                        <p className="mb-1 font-apex-label text-apex-label-sm uppercase tracking-[0.12em] text-apex-on-surface-variant">
                          {AGENT_LABEL[message.agent ?? ""] ?? "Tutor"}
                        </p>
                        <RichText text={message.content} />
                        {message.citations && message.citations.length > 0 && (
                          <div className="mt-2 border-t border-apex-outline-variant pt-2">
                            <p className="font-apex-label text-apex-label-sm uppercase tracking-wide text-apex-on-surface-variant">
                              {message.citations.length} curriculum source
                              {message.citations.length === 1 ? "" : "s"}
                            </p>
                            <ul className="mt-1 space-y-0.5">
                              {message.citations.slice(0, 3).map((citation) => (
                                <li
                                  key={citation.chunk_id}
                                  className="flex items-center justify-between gap-2 font-apex-body text-apex-label-sm text-apex-on-surface-variant"
                                >
                                  <span className="truncate">
                                    {citation.chapter ?? "NCERT"} · {citation.section ?? "excerpt"}
                                  </span>
                                  <span className="font-apex-mono text-apex-primary">
                                    {pct(citation.similarity)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        {message.confidence != null && (
                          <p className="mb-1 text-right font-apex-mono text-apex-label-sm tabular-nums text-apex-on-secondary-container/80">
                            confidence {pct(message.confidence)}
                          </p>
                        )}
                        <RichText text={message.content} />
                      </>
                    )}
                  </div>
                </article>
              ))}

              {(busy || draft) && (
                <article className="flex justify-start gap-2.5">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-apex-full bg-apex-primary-container text-apex-primary">
                    <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                  </span>
                  <div className="max-w-[86%] rounded-apex-lg rounded-bl-apex-sm border border-apex-outline-variant bg-apex-surface-lowest px-3.5 py-2.5">
                    {pipelineNodes.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-1">
                        {pipelineNodes.map((node) => (
                          <span
                            key={node}
                            className={`inline-flex items-center gap-1 rounded-apex-full px-1.5 py-0.5 font-apex-label text-apex-label-sm ${
                              pipeline[node] === "end"
                                ? "bg-apex-primary-container text-apex-on-primary-container"
                                : "bg-apex-tertiary-container text-apex-on-tertiary-container"
                            }`}
                          >
                            {pipeline[node] === "end" ? (
                              <Check className="h-2.5 w-2.5" />
                            ) : (
                              <Loader className="h-2.5 w-2.5" />
                            )}
                            {NODE_LABEL[node] ?? node}
                          </span>
                        ))}
                      </div>
                    )}
                    {draft ? (
                      <p className="prose-tutor whitespace-pre-wrap text-pretty font-apex-body text-apex-body-lg text-apex-on-surface">
                        {draft}
                        <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-apex-primary align-middle" />
                      </p>
                    ) : (
                      <p className="font-apex-body text-apex-body-md text-apex-on-surface-variant">
                        Consulting the curriculum…
                      </p>
                    )}
                    {critique && (
                      <p
                        className={`mt-2 flex items-center gap-1.5 font-apex-label text-apex-label-sm ${
                          critique.leaked ? "text-apex-error" : "text-apex-primary"
                        }`}
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {critique.leaked
                          ? `Critic blocked ${critique.attempts ?? 1} leaked draft${(critique.attempts ?? 1) === 1 ? "" : "s"}`
                          : "Critic cleared the draft before tokens"}
                      </p>
                    )}
                    {citations.length > 0 && (
                      <p className="mt-1.5 font-apex-label text-apex-label-sm text-apex-on-surface-variant">
                        Reading {citations.length} curriculum excerpt{citations.length === 1 ? "" : "s"}
                      </p>
                    )}
                  </div>
                </article>
              )}

              {chatError && (
                <div className="flex items-start gap-2 rounded-apex-lg border border-apex-error/30 bg-apex-error-container px-3 py-2.5 font-apex-body text-apex-body-md text-apex-on-error-container">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="flex-1">
                    {chatError}
                    <button
                      type="button"
                      onClick={() => setChatError(null)}
                      className="ml-2 underline underline-offset-2"
                    >
                      dismiss
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="border-t border-apex-outline-variant bg-apex-surface-lowest p-3 sm:p-4">
            <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={busy}
                  onClick={() => void sendMessage(prompt)}
                  className="shrink-0 rounded-apex-full border border-apex-outline-variant bg-apex-surface-low px-2.5 py-1 font-apex-label text-apex-label-sm text-apex-on-surface-variant transition-colors hover:border-apex-primary/40 hover:text-apex-primary disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>

            <div className="rounded-apex-lg border border-apex-outline-variant bg-apex-surface-lowest focus-within:border-apex-primary/40 focus-within:ring-2 focus-within:ring-apex-primary/15">
              <textarea
                ref={inputRef}
                rows={2}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder="Ask for a hint, explain your reasoning, or say what you remember…"
                aria-label="Message the tutor"
                className="max-h-32 min-h-[52px] w-full resize-none border-0 bg-transparent px-3.5 pt-3 font-apex-body text-apex-body-lg text-apex-on-surface outline-none placeholder:text-apex-on-surface-variant"
              />
              <div className="flex items-center gap-2 px-2.5 pb-2.5">
                <ApexVoiceMic
                  disabled={busy}
                  onTranscript={(transcript) =>
                    setInput((previous) => (previous ? `${previous} ${transcript}` : transcript))
                  }
                  onError={(message) => showToast(message)}
                />
                <span className="hidden font-apex-body text-apex-label-sm text-apex-on-surface-variant sm:inline">
                  Enter to send · Shift+Enter for a new line
                </span>
                <button
                  type="button"
                  onClick={() => void sendMessage()}
                  disabled={!input.trim() || busy}
                  className={`ml-auto inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-apex-full transition-colors ${
                    input.trim() && !busy
                      ? "bg-apex-primary text-apex-on-primary hover:bg-apex-on-primary-container"
                      : "cursor-not-allowed bg-apex-surface-high text-apex-on-surface-variant"
                  }`}
                  aria-label="Send message"
                >
                  {busy ? <Loader className="h-4 w-4" /> : <ArrowUp className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="mt-2 rounded-apex-lg border border-apex-outline-variant bg-apex-surface-low px-3 py-2">
              <ApexConfidenceSlider
                id="apex-studio-confidence"
                value={confidence}
                onChange={setConfidence}
                disabled={busy}
                label="Confidence in your answer"
                readout={confidence >= 60 ? "primary" : "tertiary"}
              />
            </div>
          </div>
        </section>

        {/* Mastery + prove it */}
        <aside className="order-2 flex min-h-0 flex-col gap-4 lg:order-3 lg:overflow-y-auto lg:pl-0.5">
          <section className="apex-shadow rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-apex-headline text-apex-title-md text-apex-on-surface">
                <Gauge className="h-4 w-4 text-apex-primary" />
                Live mastery
              </h2>
              <span className="rounded-apex-full bg-apex-primary-container px-2 py-0.5 font-apex-label text-apex-label-sm text-apex-on-primary-container">
                RT-BKT
              </span>
            </div>

            <div className="mt-3 flex items-center gap-4">
              <MasteryRing value={mastery?.composite ?? 0} />
              <div className="min-w-0 flex-1 space-y-2.5">
                {[
                  { label: "Knowledge", value: mastery?.p_known ?? 0, color: "#005d42" },
                  { label: "Recall", value: mastery?.retrievability ?? 0, color: "#10b981" },
                  { label: "Calibration", value: calibration ?? 0, color: "#9b4500" },
                ].map((row) => (
                  <div key={row.label}>
                    <div className="flex items-center justify-between font-apex-label text-apex-label-sm">
                      <span className="text-apex-on-surface-variant">{row.label}</span>
                      <span className="font-apex-mono tabular-nums text-apex-on-surface">
                        {pct(row.value)}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-apex-full bg-apex-surface-high">
                      <span
                        className="block h-full rounded-apex-full"
                        style={{ width: pct(row.value), backgroundColor: row.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-3 flex items-start gap-2 rounded-apex-lg bg-apex-surface-low px-3 py-2.5">
              <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-apex-tertiary" />
              <div className="min-w-0">
                <p className="font-apex-label text-apex-label-sm uppercase tracking-wide text-apex-on-surface-variant">
                  Next FSRS review
                </p>
                <p className="font-apex-body text-apex-body-md text-apex-on-surface">
                  {mastery?.due_at ? formatRelative(mastery.due_at) : "after your first proof"}
                </p>
              </div>
            </div>
          </section>

          <section className="apex-shadow rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-apex-headline text-apex-title-md text-apex-on-surface">
                <Award className="h-4 w-4 text-apex-tertiary" />
                Prove it
              </h2>
              <span className="font-apex-body text-apex-label-sm text-apex-on-surface-variant">
                Evidence, not vibes
              </span>
            </div>

            <div className="mt-3 flex flex-col gap-2.5">
              <Link
                href={`/learn/${sessionId}/transfer`}
                className="group flex items-start gap-3 rounded-apex-lg border border-apex-primary/25 bg-apex-primary-container/60 p-3 transition-colors hover:border-apex-primary/50 hover:bg-apex-primary-container"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-apex-md bg-apex-primary text-apex-on-primary">
                  <Target className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-apex-label text-apex-label-lg text-apex-on-primary-container">
                    Transfer test
                  </span>
                  <span className="mt-0.5 block font-apex-body text-apex-label-sm leading-relaxed text-apex-on-primary-container/80">
                    Apply the idea to a brand-new situation. Deep reasoning graded.
                  </span>
                </span>
                <span className="mt-1 text-apex-primary transition-transform group-hover:translate-x-0.5">
                  →
                </span>
              </Link>

              <Link
                href={`/learn/${sessionId}/teach`}
                className="group flex items-start gap-3 rounded-apex-lg border border-apex-secondary/25 bg-apex-secondary-container/60 p-3 transition-colors hover:border-apex-secondary/50 hover:bg-apex-secondary-container"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-apex-md bg-apex-secondary text-apex-on-secondary">
                  <Bot className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-apex-label text-apex-label-lg text-apex-on-secondary-container">
                    Teach the Novice AI
                  </span>
                  <span className="mt-0.5 block font-apex-body text-apex-label-sm leading-relaxed text-apex-on-secondary-container/80">
                    Explain it to a peer who knows nothing. Four rubric checks.
                  </span>
                </span>
                <span className="mt-1 text-apex-secondary transition-transform group-hover:translate-x-0.5">
                  →
                </span>
              </Link>
            </div>

            <p className="mt-3 flex items-start gap-1.5 font-apex-body text-apex-label-sm leading-relaxed text-apex-on-surface-variant">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-apex-tertiary" />
              Each proof updates BKT and FSRS, then mints a SHA-256 receipt.
            </p>
          </section>

          <section className="rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-4">
            <p className="font-apex-label text-apex-label-sm uppercase tracking-[0.14em] text-apex-on-surface-variant">
              Session facts
            </p>
            <dl className="mt-2 space-y-1.5 font-apex-mono text-apex-label-sm text-apex-on-surface-variant">
              <div className="flex justify-between gap-2">
                <dt>session</dt>
                <dd className="truncate text-apex-on-surface">{session.id.slice(0, 8)}…</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>mode</dt>
                <dd className="text-apex-on-surface">{session.mode}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>turns</dt>
                <dd className="text-apex-on-surface">{session.turns.length}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>reviews</dt>
                <dd className="text-apex-on-surface">{session.mastery.reps}</dd>
              </div>
            </dl>
          </section>
        </aside>
      </main>

      <KnowledgeGraphModal
        open={graphOpen}
        onClose={() => setGraphOpen(false)}
        graph={graph}
        currentId={session.concept.id}
        learnerName={session.learner.display_name}
        conceptTitle={session.concept.title}
      />
      <ApexToast message={toast} />
    </div>
  );
}
