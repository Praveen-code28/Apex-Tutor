"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ApiError, createSession, listConcepts } from "@/lib/api";
import type { Concept } from "@/lib/types";
import {
  ArrowRight,
  BookOpen,
  Compass,
  Fingerprint,
  Gauge,
  ShieldCheck,
  Zap,
} from "@/components/icons";

export function LandingView() {
  const router = useRouter();
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [slug, setSlug] = useState("quadratic_equations");
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    listConcepts()
      .then((rows) => {
        if (!alive) return;
        setConcepts(rows);
        if (rows.length && !rows.some((r) => r.slug === slug)) setSlug(rows[0].slug);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [slug]);

  async function launch(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || !slug || pending) return;
    setPending(true);
    setError(null);
    try {
      const session = await createSession({ concept_slug: slug, learner_name: name.trim() });
      router.push(`/learn/${session.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start the local engine.");
      setPending(false);
    }
  }

  const steps = [
    {
      icon: <Compass className="h-5 w-5" />,
      title: "Calibrate",
      body: "A 3-question probe plus a confidence slider places you on the RT-BKT prior. No grades, no pressure.",
    },
    {
      icon: <ShieldCheck className="h-5 w-5" />,
      title: "Guard the answer",
      body: "The adversarial critic reads every draft before a single token reaches the browser. Leaks are rewritten, not retracted.",
    },
    {
      icon: <Fingerprint className="h-5 w-5" />,
      title: "Mint the proof",
      body: "Every graded checkpoint updates BKT and FSRS, then appends a SHA-256 receipt you can verify by hand.",
    },
  ];

  return (
    <main className="apex-root min-h-dvh bg-apex-surface text-apex-on-surface">
      <header className="border-b border-apex-outline-variant bg-apex-surface-lowest">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-apex-md bg-apex-primary text-apex-on-primary">
              <Compass className="h-5 w-5" />
            </span>
            <div>
              <p className="font-apex-headline text-apex-title-md leading-tight">Apex Tutor</p>
              <p className="font-apex-label text-apex-label-md text-apex-on-surface-variant">
                Offline-first Socratic engine
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-apex-secondary-container bg-apex-secondary-container px-3 py-1 font-apex-mono text-apex-label-md text-apex-on-secondary-container">
            <Zap className="h-3.5 w-3.5" /> RTX 5050 · Local
          </span>
        </div>
      </header>

      <section className="mx-auto grid max-w-6xl gap-10 px-6 py-14 lg:grid-cols-[1.1fr_0.9fr] lg:py-20">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full bg-apex-secondary-container px-3 py-1 font-apex-label text-apex-label-md text-apex-on-secondary-container">
            <span className="h-1.5 w-1.5 rounded-full bg-apex-secondary" />
            NCERT Class 10 · Mathematics · Stateful tutor
          </p>
          <h1 className="mt-5 font-apex-display text-apex-display-md text-apex-on-surface">
            Teach less.
            <br />
            <span className="italic text-apex-primary">Prove more.</span>
          </h1>
          <p className="mt-5 max-w-xl font-apex-body text-apex-body-lg text-apex-on-surface-variant">
            Apex Tutor keeps a live model of what you actually know. Every hint updates RT-BKT
            mastery and FSRS-6 memory, and each checkpoint mints a tamper-evident SHA-256 receipt.
            No API key, no cloud bill — chat, critic, and embeddings all run on your local GPU.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-apex-outline-variant bg-apex-surface-lowest px-3 py-1 font-apex-label text-apex-label-md text-apex-on-surface-variant">
              <ShieldCheck className="h-3.5 w-3.5 text-apex-secondary" /> Critic before tokens
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-apex-outline-variant bg-apex-surface-lowest px-3 py-1 font-apex-label text-apex-label-md text-apex-on-surface-variant">
              <Fingerprint className="h-3.5 w-3.5 text-apex-primary" /> SHA-256 receipts
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-apex-outline-variant bg-apex-surface-lowest px-3 py-1 font-apex-label text-apex-label-md text-apex-on-surface-variant">
              <Gauge className="h-3.5 w-3.5 text-apex-secondary" /> RT-BKT · FSRS-6
            </span>
          </div>

          <div className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-apex-outline-variant pt-6">
            {[
              ["7", "Agents"],
              ["RT-BKT", "Mastery model"],
              ["FSRS-6", "Scheduler"],
            ].map(([v, l]) => (
              <div key={l}>
                <dt className="font-apex-label text-apex-label-md text-apex-on-surface-variant">{l}</dt>
                <dd className="mt-1 font-apex-headline text-3xl text-apex-on-surface">{v}</dd>
              </div>
            ))}
          </div>
        </div>

        <form
          onSubmit={launch}
          className="h-fit rounded-apex-2xl border border-apex-outline-variant bg-apex-surface-lowest p-6 shadow-sm sm:p-7"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-apex-headline text-apex-headline-md">Launch local engine</h2>
            <span className="rounded-full border border-apex-outline-variant px-2.5 py-0.5 font-apex-label text-apex-label-md text-apex-on-surface-variant">
              {concepts.length > 0 ? `${concepts.length} concepts` : "NCERT"}
            </span>
          </div>
          <p className="mt-2 font-apex-body text-apex-body-md text-apex-on-surface-variant">
            A session seeds the tutor with your current mastery and prerequisite graph. No account,
            no password.
          </p>
          <div className="mt-6 space-y-4">
            <label className="block">
              <span className="font-apex-label text-apex-label-lg">Learner name</span>
              <input
                className="mt-1.5 w-full rounded-apex-md border border-apex-outline-variant bg-apex-surface px-3 py-2 font-apex-body text-apex-body-md text-apex-on-surface outline-none focus:border-apex-primary"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex"
                maxLength={120}
                required
              />
            </label>
            <label className="block">
              <span className="font-apex-label text-apex-label-lg">Concept</span>
              <select
                className="mt-1.5 w-full rounded-apex-md border border-apex-outline-variant bg-apex-surface px-3 py-2 font-apex-body text-apex-body-md text-apex-on-surface outline-none focus:border-apex-primary"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
              >
                {concepts.length === 0 && <option value="quadratic_equations">Quadratic Equations</option>}
                {concepts.map((c) => (
                  <option key={c.id} value={c.slug}>
                    {c.chapter ? `${c.chapter} · ` : ""}
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {error && (
            <p className="mt-4 rounded-apex-md border border-apex-error-container bg-apex-error-container px-3 py-2 font-apex-body text-apex-body-md text-apex-on-error-container">
              {error}
            </p>
          )}
          <button
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-apex-md bg-apex-primary px-4 py-2.5 font-apex-label text-apex-label-lg text-apex-on-primary transition hover:bg-apex-on-primary-container disabled:opacity-60"
            disabled={pending || !name.trim()}
          >
            {pending ? "Booting local engine…" : "Launch Local Engine"}
            {!pending && <ArrowRight className="h-4 w-4" />}
          </button>
          <p className="mt-3 text-center font-apex-label text-apex-label-sm text-apex-on-surface-variant">
            <Link href="/learn/booting" className="underline underline-offset-2 hover:text-apex-primary">
              View boot &amp; calibration
            </Link>{" "}
            ·{" "}
            <Link href="/learn/dashboard" className="underline underline-offset-2 hover:text-apex-primary">
              Dashboard
            </Link>
          </p>
        </form>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-16">
        <div className="border-t border-apex-outline-variant pt-10">
          <h2 className="font-apex-headline text-apex-headline-lg">How it works</h2>
          <p className="mt-2 max-w-2xl font-apex-body text-apex-body-md text-apex-on-surface-variant">
            A hint is only useful if it leaves evidence.
          </p>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {steps.map((s, i) => (
              <article
                key={s.title}
                className="rounded-apex-xl border border-apex-outline-variant bg-apex-surface-lowest p-6 shadow-sm"
              >
                <span className="font-apex-mono text-apex-label-md text-apex-primary">
                  0{i + 1}
                </span>
                <div className="mt-3 flex h-10 w-10 items-center justify-center rounded-apex-md bg-apex-secondary-container text-apex-on-secondary-container">
                  {s.icon}
                </div>
                <h3 className="mt-3 font-apex-headline text-apex-title-md">{s.title}</h3>
                <p className="mt-2 font-apex-body text-apex-body-md text-apex-on-surface-variant">
                  {s.body}
                </p>
              </article>
            ))}
          </div>
        </div>
        <footer className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t border-apex-outline-variant pt-6 font-apex-mono text-apex-label-sm text-apex-on-surface-variant">
          <span className="flex items-center gap-2">
            <BookOpen className="h-3.5 w-3.5" /> Apex Tutor — proof, not vibes
          </span>
          <span>RT-BKT · FSRS-6 · SHA-256 · pgvector · Ollama</span>
        </footer>
      </section>
    </main>
  );
}
