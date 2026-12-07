"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { API_BASE, listConcepts } from "@/lib/api";
import type { Concept } from "@/lib/types";
import {
  Award,
  Compass,
  Fingerprint,
  Gauge,
  Trophy,
  Zap,
} from "@/components/icons";

interface Health {
  status?: string;
  llm_provider?: string;
  database?: string;
}

export function DashboardView() {
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [health, setHealth] = useState<Health | null>(null);

  useEffect(() => {
    listConcepts().then(setConcepts).catch(() => {});
    fetch(`${API_BASE}/health`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("health"))))
      .then((h: Health) => setHealth(h))
      .catch(() => {});
  }, []);

  const cards = [
    {
      icon: <Trophy className="h-5 w-5" />,
      label: "Total concepts mastered",
      value: "0",
      hint: "Complete a transfer test to mint your first proof.",
      tone: "text-apex-on-secondary-container bg-apex-secondary-container border-apex-secondary-container",
    },
    {
      icon: <Zap className="h-5 w-5" />,
      label: "Local engine",
      value: health?.llm_provider === "ollama" ? "RTX 5050 · Active" : "Booting…",
      hint: `llm ${health?.llm_provider ?? "…"} · db ${health?.database ?? "…"}`,
      tone: "text-apex-on-primary-container bg-apex-primary-container border-apex-primary-container",
    },
    {
      icon: <Gauge className="h-5 w-5" />,
      label: "Curriculum loaded",
      value: `${concepts.length.toLocaleString()}`,
      hint: "NCERT concepts with prerequisite edges.",
      tone: "text-apex-on-surface-variant bg-apex-surface-low border-apex-outline-variant",
    },
    {
      icon: <Fingerprint className="h-5 w-5" />,
      label: "Receipts minted",
      value: "0",
      hint: "SHA-256 hash-chained proof-of-learning records.",
      tone: "text-apex-on-surface-variant bg-apex-surface-low border-apex-outline-variant",
    },
  ];

  return (
    <main className="apex-root min-h-dvh bg-apex-surface text-apex-on-surface">
      <header className="sticky top-0 z-30 border-b border-apex-outline-variant bg-apex-surface-lowest shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-apex-md bg-apex-primary text-apex-on-primary">
              <Compass className="h-5 w-5" />
            </span>
            <div>
              <p className="font-apex-headline text-apex-title-md leading-tight">Apex Tutor</p>
              <p className="font-apex-label text-apex-label-md text-apex-on-surface-variant">Student Dashboard</p>
            </div>
          </div>
          <Link
            href="/"
            className="rounded-apex-md border border-apex-outline-variant bg-apex-surface-lowest px-3 py-1.5 font-apex-label text-apex-label-md hover:border-apex-primary"
          >
            Launch engine
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-apex-headline text-apex-headline-lg">Dashboard</h1>
            <p className="mt-2 font-apex-body text-apex-body-md text-apex-on-surface-variant">
              Your local learning evidence at a glance.
            </p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-apex-secondary-container bg-apex-secondary-container px-3 py-1 font-apex-mono text-apex-label-md text-apex-on-secondary-container">
            <Award className="h-3.5 w-3.5" /> {health?.status ?? "…"}
          </span>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((c) => (
            <article
              key={c.label}
              className={`rounded-apex-xl border p-5 shadow-sm ${c.tone}`}
            >
              <div className="flex items-center gap-2 font-apex-label text-apex-label-md">
                {c.icon}
                {c.label}
              </div>
              <p className="mt-3 font-apex-headline text-apex-headline-md">{c.value}</p>
              <p className="mt-1 font-apex-body text-apex-body-md opacity-80">{c.hint}</p>
            </article>
          ))}
        </div>

        <section className="mt-10 rounded-apex-2xl border border-apex-outline-variant bg-apex-surface-lowest shadow-sm">
          <div className="flex items-center justify-between border-b border-apex-outline-variant px-6 py-4">
            <h2 className="font-apex-headline text-apex-title-md">Receipt history</h2>
            <Link
              href="/learn"
              className="inline-flex items-center gap-1.5 rounded-apex-md bg-apex-primary px-3 py-1.5 font-apex-label text-apex-label-md text-apex-on-primary hover:bg-apex-on-primary-container"
            >
              <Fingerprint className="h-3.5 w-3.5" /> Mint a receipt
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full font-apex-body text-apex-body-md">
              <thead>
                <tr className="border-b border-apex-outline-variant text-left font-apex-label text-apex-label-md text-apex-on-surface-variant">
                  <th className="px-6 py-3">Seq</th>
                  <th className="px-6 py-3">Claim</th>
                  <th className="px-6 py-3">Mastery Δ</th>
                  <th className="px-6 py-3">SHA-256</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td colSpan={4} className="px-6 py-10 text-center text-apex-on-surface-variant">
                    No receipts yet. Start a session, pass a transfer test, and your proof-of-learning
                    record will appear here.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
