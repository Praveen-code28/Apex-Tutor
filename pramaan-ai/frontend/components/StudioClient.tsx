"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { AssessmentPanel } from "@/components/AssessmentPanel";
import { ChatPanel } from "@/components/ChatPanel";
import { CurriculumGraph } from "@/components/CurriculumGraph";
import { MasteryPanel } from "@/components/MasteryPanel";
import { Seal } from "@/components/Seal";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Brain,
  Expand,
  Gauge,
  Loader,
  RotateCcw,
  Shrink,
} from "@/components/icons";
import { ApiError, getSession, getSessionGraph } from "@/lib/api";
import type {
  CurriculumGraph as CurriculumGraphData,
  Grading,
  Mastery,
  SessionDetail,
} from "@/lib/types";

type MobileTab = "tutor" | "graph" | "progress";

const LEGEND = [
  { label: "Current", color: "#c2410c" },
  { label: "Mastered", color: "#0f766e" },
  { label: "Learning", color: "#0f766e" },
  { label: "Locked", color: "#d6d3d1" },
];

export function StudioClient({ sessionId }: { sessionId: string }) {
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [graph, setGraph] = useState<CurriculumGraphData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [degraded, setDegraded] = useState<string[]>([]);
  const [tab, setTab] = useState<MobileTab>("tutor");
  const [graphOpen, setGraphOpen] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [detail, curriculum] = await Promise.all([
        getSession(sessionId),
        getSessionGraph(sessionId),
      ]);
      setSession(detail);
      setGraph(curriculum);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? `${err.message} (HTTP ${err.status})`
          : "Could not load this studio. Is the API running on port 8000?",
      );
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!graphOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setGraphOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [graphOpen]);

  const handleMastery = useCallback((mastery: Mastery) => {
    setSession((previous) => (previous ? { ...previous, mastery } : previous));
  }, []);

  const handleGraded = useCallback(
    async (_grading: Grading) => {
      try {
        const [detail, curriculum] = await Promise.all([
          getSession(sessionId),
          getSessionGraph(sessionId),
        ]);
        setSession(detail);
        setGraph(curriculum);
      } catch {
        // The grading panel already shows the receipt; a stale graph is acceptable.
      }
    },
    [sessionId],
  );

  if (error) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center px-6 text-center">
        <AlertTriangle className="h-10 w-10 text-rose" />
        <h1 className="wordmark mt-4 text-2xl">Studio unavailable</h1>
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

  if (!session || !graph) {
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-muted">
          <Loader className="h-6 w-6" />
          <p className="eyebrow">Opening the room</p>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-line-soft bg-ink/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 lg:px-6">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Apex Tutor home">
            <Seal className="h-8 w-8" />
            <span className="wordmark hidden text-lg sm:inline">Apex Tutor</span>
          </Link>

          <span className="hidden h-6 w-px bg-line md:block" />

          <div className="min-w-0 flex-1">
            <p className="eyebrow text-[0.6rem]">
              {session.concept.chapter ?? "Mathematics"} · {session.learner.display_name}
            </p>
            <h1 className="truncate text-sm font-semibold text-parchment sm:text-base">
              {session.concept.title}
            </h1>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="pill">
              <BookOpen className="h-3 w-3" />
              English (US)
            </span>
            <span className="pill">
              <Gauge className="h-3 w-3 text-teal" />
              {Math.round(session.mastery.composite * 100)}%
            </span>
            <Link className="btn btn-quiet !px-2" href="/" title="Leave studio">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </div>
        </div>

        <div className="mx-auto flex max-w-[1500px] gap-1 px-4 pb-2 lg:hidden">
          {(
            [
              { id: "tutor", label: "Tutor", icon: Brain },
              { id: "graph", label: "Graph", icon: BookOpen },
              { id: "progress", label: "Progress", icon: Gauge },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                  tab === item.id
                    ? "bg-panel-2 text-saffron"
                    : "text-muted hover:text-parchment"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      <div className="mx-auto w-full max-w-[1500px] flex-1 px-4 pb-6 pt-4 lg:min-h-0 lg:px-6">
        {degraded.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-saffron/30 bg-saffron/[0.07] px-3 py-2 text-[0.7rem] leading-relaxed text-saffron">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span className="font-semibold">Degraded mode:</span>
            <span className="text-parchment/90">
              {degraded.includes("llm:offline")
                ? "the tutor used the deterministic offline fallback. "
                : ""}
              {degraded.includes("retrieval:embeddings")
                ? "embeddings were unavailable, so retrieval fell back to lexical search."
                : ""}
              {!degraded.includes("llm:offline") && !degraded.includes("retrieval:embeddings")
                ? degraded.join(", ")
                : ""}
            </span>
          </div>
        )}

        <div className="grid gap-4 lg:h-[calc(100dvh-86px)] lg:grid-cols-[minmax(300px,370px)_minmax(0,1fr)_minmax(300px,352px)]">
          <aside
            className={`surface min-h-0 flex-col overflow-hidden ${
              tab === "graph" ? "flex h-[62dvh] lg:h-auto" : "hidden lg:flex"
            }`}
          >
            <div className="flex items-center justify-between gap-2 border-b border-line-soft px-4 py-3">
              <h2 className="wordmark text-lg">Prerequisite graph</h2>
              <div className="flex items-center gap-1.5">
                <span className="pill">{graph.nodes.length} concepts</span>
                <button
                  type="button"
                  className="btn btn-quiet !p-1.5"
                  onClick={() => setGraphOpen(true)}
                  aria-label="Expand the prerequisite graph"
                  title="Expand graph"
                >
                  <Expand className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1">
              <CurriculumGraph graph={graph} currentId={session.concept.id} />
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-line-soft px-4 py-2.5">
              {LEGEND.map((entry) => (
                <span key={entry.label} className="flex items-center gap-1.5 text-[0.62rem] text-muted">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: entry.color }}
                  />
                  {entry.label}
                </span>
              ))}
            </div>
          </aside>

          <div
            className={`min-h-0 ${
              tab === "tutor" ? "flex h-[72dvh] flex-col lg:h-auto" : "hidden lg:flex lg:flex-col"
            }`}
          >
            <ChatPanel
              session={session}
              onMastery={handleMastery}
              onDegraded={setDegraded}
            />
          </div>

          <div
            className={`min-h-0 space-y-4 overflow-y-auto pr-0.5 ${
              tab === "progress" ? "block" : "hidden lg:block"
            }`}
          >
            <MasteryPanel mastery={session.mastery} learner={session.learner} />
            <AssessmentPanel session={session} onGraded={handleGraded} />
            <div className="surface px-4 py-3">
              <p className="eyebrow">Session</p>
              <dl className="mt-2 space-y-1.5 font-mono text-[0.65rem] text-muted">
                <div className="flex justify-between gap-2">
                  <dt>id</dt>
                  <dd className="truncate text-parchment/80">{session.id.slice(0, 8)}…</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>mode</dt>
                  <dd className="text-parchment/80">{session.mode}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>turns</dt>
                  <dd className="text-parchment/80">{session.turns.length}</dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      </div>

      {graphOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/80 p-3 backdrop-blur-sm sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Expanded prerequisite graph"
          onClick={() => setGraphOpen(false)}
        >
          <div
            className="surface flex h-[88dvh] w-full max-w-6xl flex-col overflow-hidden shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-line-soft px-4 py-3 sm:px-5">
              <div>
                <h2 className="wordmark text-lg sm:text-xl">Prerequisite graph</h2>
                <p className="eyebrow mt-1">
                  {session.concept.title} · {graph.nodes.length} concepts
                </p>
              </div>
              <button
                type="button"
                className="btn btn-quiet !p-2"
                onClick={() => setGraphOpen(false)}
                aria-label="Close expanded graph"
                title="Close"
              >
                <Shrink className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 bg-ink/40">
              <CurriculumGraph graph={graph} currentId={session.concept.id} />
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line-soft px-4 py-2.5 sm:px-5">
              {LEGEND.map((entry) => (
                <span
                  key={entry.label}
                  className="flex items-center gap-1.5 text-[0.65rem] text-muted"
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: entry.color }}
                  />
                  {entry.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
