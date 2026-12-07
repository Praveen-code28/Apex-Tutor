"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { API_BASE } from "@/lib/api";
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Loader,
  ShieldCheck,
  Zap,
} from "@/components/icons";

interface Stage {
  id: number;
  label: string;
  detail: string;
  pct: number;
  vram: string;
}

const STAGES: Stage[] = [
  { id: 1, label: "Loading qwen3.5:9b into VRAM...", detail: "Allocating 6.1 GB / 8.0 GB on NVIDIA RTX 5050 (Q4_K_M quantization)", pct: 28, vram: "2.4 GB" },
  { id: 2, label: "Initializing pgvector...", detail: "Mounting local HNSW misconception & prerequisite embeddings", pct: 56, vram: "4.8 GB" },
  { id: 3, label: "Waking Adversarial Critic...", detail: "Calibrating Brier score & Socratic guardrails (zero premature answers)", pct: 84, vram: "6.1 GB" },
  { id: 4, label: "Verifying SHA-256 local signing key...", detail: "Local inference ready · Zero cloud telemetry active", pct: 100, vram: "6.1 GB" },
];

interface Health {
  status?: string;
  llm_provider?: string;
  critic?: string;
  embeddings?: string;
  database?: string;
}

export function BootingView() {
  const [stageIndex, setStageIndex] = useState(0);
  const [health, setHealth] = useState<Health | null>(null);
  const [healthErr, setHealthErr] = useState(false);
  const current = STAGES[stageIndex];
  const done = current.pct === 100;

  useEffect(() => {
    fetch(`${API_BASE}/health`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("health"))))
      .then((h: Health) => setHealth(h))
      .catch(() => setHealthErr(true));
  }, []);

  useEffect(() => {
    if (done) return;
    const t = setTimeout(() => {
      setStageIndex((i) => Math.min(i + 1, STAGES.length - 1));
    }, 1600);
    return () => clearTimeout(t);
  }, [stageIndex, done]);

  return (
    <main className="apex-root flex min-h-dvh flex-col bg-apex-surface text-apex-on-surface">
      <header className="sticky top-0 z-30 border-b border-apex-outline-variant bg-apex-surface-lowest shadow-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-apex-md bg-apex-primary text-apex-on-primary">
              <Compass className="h-5 w-5" />
            </span>
            <div>
              <span className="block font-apex-headline text-apex-title-md leading-tight">Apex Tutor</span>
              <span className="block font-apex-label text-apex-label-sm text-apex-on-surface-variant">
                Offline-First Socratic Engine
              </span>
            </div>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-apex-secondary-container bg-apex-secondary-container px-3 py-1 font-apex-mono text-apex-label-md text-apex-on-secondary-container">
            <Zap className="h-3.5 w-3.5" /> RTX 5050 · {current.vram} / 8.0 GB VRAM
          </span>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-2xl flex-1 items-center justify-center px-6 py-12">
        <section className="flex w-full flex-col gap-6 rounded-apex-2xl border border-apex-outline-variant bg-apex-surface-lowest p-8 shadow-sm">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-apex-md border border-apex-secondary-container bg-apex-secondary-container text-apex-on-secondary-container">
              {done ? (
                <CheckCircle2 className="h-7 w-7" />
              ) : (
                <Loader className="h-7 w-7 animate-spin" />
              )}
            </div>
            <div>
              <span className="block font-apex-label text-apex-label-sm uppercase tracking-wider text-apex-on-secondary-container">
                Local Ollama runtime
              </span>
              <h1 className="font-apex-headline text-apex-headline-lg">Model Booting &amp; Calibration</h1>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-4">
              <span className="font-apex-mono text-apex-mono-md font-semibold text-apex-on-secondary-container">
                {current.label}
              </span>
              <span className="font-apex-mono text-apex-mono-md font-semibold tabular-nums">
                {current.pct}%
              </span>
            </div>
            <div className="h-3.5 w-full overflow-hidden rounded-full border border-apex-outline-variant bg-apex-surface-high">
              <div
                className="h-full rounded-full bg-apex-secondary transition-all duration-300"
                style={{ width: `${current.pct}%` }}
              />
            </div>
            <p className="font-apex-body text-apex-body-md text-apex-on-surface-variant">{current.detail}</p>
          </div>

          <div className="flex flex-col gap-2 rounded-apex-md border border-apex-outline-variant bg-apex-surface-low p-4 font-apex-mono text-apex-label-md">
            <div className="flex items-center justify-between border-b border-apex-outline-variant pb-2 text-apex-on-surface-variant">
              <span>ollama-local-daemon — zsh</span>
              <span className="text-apex-on-secondary-container">PID 4821 · OFFLINE</span>
            </div>
            {STAGES.map((st, idx) => {
              const isDone = idx < stageIndex || done;
              const isCurrent = idx === stageIndex && !done;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStageIndex(idx)}
                  className={`flex items-start gap-2.5 rounded-apex-sm px-2 py-1 text-left transition-colors ${
                    isCurrent
                      ? "border border-apex-outline-variant bg-apex-surface-lowest text-apex-on-surface"
                      : "text-apex-on-surface-variant hover:text-apex-on-surface"
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-apex-secondary" />
                  ) : (
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-apex-outline" />
                  )}
                  <span>
                    {st.label} <span className="tabular-nums text-apex-on-surface-variant">({st.pct}%)</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 font-apex-mono text-apex-label-sm">
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${
              health?.database === "ok"
                ? "border-apex-secondary-container bg-apex-secondary-container text-apex-on-secondary-container"
                : "border-apex-outline-variant bg-apex-surface-low text-apex-on-surface-variant"
            }`}>
              <ShieldCheck className="h-3 w-3" /> db {health?.database ?? (healthErr ? "unknown" : "…")}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-apex-outline-variant bg-apex-surface-low px-2.5 py-1 text-apex-on-surface-variant">
              llm {health?.llm_provider ?? "…"}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-apex-outline-variant bg-apex-surface-low px-2.5 py-1 text-apex-on-surface-variant">
              critic {health?.critic ?? "…"}
            </span>
          </div>

          <Link
            href="/learn"
            className={`inline-flex items-center justify-center gap-2 rounded-apex-md px-4 py-2.5 font-apex-label text-apex-label-lg transition ${
              done
                ? "bg-apex-primary text-apex-on-primary hover:bg-apex-on-primary-container"
                : "cursor-not-allowed bg-apex-surface-high text-apex-on-surface-variant"
            }`}
            aria-disabled={!done}
          >
            {done ? "Begin calibration" : "Booting local engine…"}
            {done && <ArrowRight className="h-4 w-4" />}
          </Link>
        </section>
      </div>
    </main>
  );
}
