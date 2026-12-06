"use client";

import { ArrowRight, AudioLines, BookOpen, Compass, Fingerprint, ShieldCheck, Sparkles } from "@/components/icons";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { ApiError, createSession, listConcepts } from "@/lib/api";
import type { Concept } from "@/lib/types";
import { Seal } from "@/components/Seal";

const DEMO_SESSION = "30000000-0000-4000-8000-000000000001";

export default function HomePage() {
  const router = useRouter();
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [slug, setSlug] = useState("quadratic_equations");
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingConcepts, setLoadingConcepts] = useState(true);

  useEffect(() => {
    let alive = true;
    listConcepts()
      .then((rows) => {
        if (!alive) return;
        setConcepts(rows);
        if (rows.length && !rows.some((row) => row.slug === "quadratic_equations")) {
          setSlug(rows[0].slug);
        }
      })
      .catch(() => {
        if (alive) setLoadingConcepts(false);
      })
      .finally(() => {
        if (alive) setLoadingConcepts(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const selected = useMemo(
    () => concepts.find((concept) => concept.slug === slug) ?? null,
    [concepts, slug],
  );

  async function startSession(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || !slug) return;
    setPending(true);
    setError(null);
    try {
      const session = await createSession({
        concept_slug: slug,
        learner_name: name.trim(),
      });
      router.push(`/studio/${session.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start a session.");
      setPending(false);
    }
  }

  return (
    <main className="grain relative min-h-dvh overflow-hidden">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] card-grid opacity-60" />

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-3">
          <Seal className="h-10 w-10" />
          <div>
            <p className="wordmark text-xl leading-none">Apex Tutor</p>
            <p className="eyebrow mt-1">Proof of learning</p>
          </div>
        </div>
        <nav className="flex items-center gap-2 text-sm">
          <a className="btn btn-quiet hidden sm:inline-flex" href="#method">
            Method
          </a>
          <a className="btn btn-quiet hidden sm:inline-flex" href="#curriculum">
            Curriculum
          </a>
          <a className="btn btn-ghost" href="/learn">
            <Compass className="h-3.5 w-3.5 text-teal" />
            Guided flow
          </a>
          <a className="btn btn-ghost" href={`/studio/${DEMO_SESSION}`}>
            <Sparkles className="h-3.5 w-3.5 text-saffron" />
            Demo room
          </a>
        </nav>
      </header>

      <section className="relative z-10 mx-auto grid max-w-6xl gap-12 px-6 pb-16 pt-10 lg:grid-cols-[1.15fr_0.85fr] lg:pt-16">
        <div className="animate-rise">
          <p className="eyebrow flex items-center gap-2">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-teal" />
            NCERT Class 10 · Mathematics · Stateful tutor
          </p>
          <h1 className="display-title mt-5 text-[clamp(2.9rem,7vw,5.2rem)]">
            Teach less.
            <br />
            <span className="text-saffron italic">Prove</span> more.
          </h1>
          <p className="mt-6 max-w-xl text-pretty text-[1.02rem] leading-relaxed text-muted">
            Apex Tutor keeps a live model of what a learner actually knows. Every
            diagnostic, hint, and teach-back updates RT-BKT mastery and FSRS-6
            memory — then mints a tamper-evident receipt you can verify by hand.
          </p>

          <div className="mt-8 flex flex-wrap gap-2">
            <span className="pill">
              <ShieldCheck className="h-3.5 w-3.5 text-teal" /> Critic before tokens
            </span>
            <span className="pill">
              <Fingerprint className="h-3.5 w-3.5 text-saffron" /> SHA-256 receipts
            </span>
            <span className="pill">
              <AudioLines className="h-3.5 w-3.5 text-azure" /> Sarvam voice
            </span>
          </div>

          <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-line-soft pt-6">
            <div>
              <dt className="eyebrow">Agents</dt>
              <dd className="wordmark mt-1 text-3xl">7</dd>
            </div>
            <div>
              <dt className="eyebrow">Mastery model</dt>
              <dd className="wordmark mt-1 text-3xl">RT-BKT</dd>
            </div>
            <div>
              <dt className="eyebrow">Scheduler</dt>
              <dd className="wordmark mt-1 text-3xl">FSRS-6</dd>
            </div>
          </dl>
        </div>

        <form
          onSubmit={startSession}
          className="surface animate-rise h-fit p-6 sm:p-7 lg:mt-4"
          style={{ animationDelay: "80ms" }}
        >
          <div className="flex items-center justify-between">
            <h2 className="wordmark text-2xl">Open a studio</h2>
            <span className="pill">
              {concepts.length > 0 ? `${concepts.length} concepts` : "NCERT concepts"}
            </span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            A session seeds the tutor with the learner&apos;s current mastery and
            prerequisite graph. No account, no password.
          </p>

          <div className="mt-6 space-y-4">
            <label className="block">
              <span className="eyebrow">Learner name</span>
              <input
                className="field mt-1.5"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Alex"
                maxLength={120}
                required
              />
            </label>

            <label className="block">
              <span className="eyebrow">Concept</span>
              <select
                className="field mt-1.5"
                value={slug}
                onChange={(event) => setSlug(event.target.value)}
                disabled={loadingConcepts}
              >
                {concepts.length === 0 && <option value="quadratic_equations">Quadratic Equations</option>}
                {concepts.map((concept) => (
                  <option key={concept.id} value={concept.slug}>
                    {concept.chapter ? `${concept.chapter} · ` : ""}
                    {concept.title}
                  </option>
                ))}
              </select>
            </label>

            {selected && (
              <div className="rounded-xl border border-line-soft bg-ink-2/60 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-parchment">{selected.title}</p>
                  <span className="pill">{Math.round(selected.difficulty * 100)}% difficulty</span>
                </div>
                <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted">
                  {selected.description}
                </p>
              </div>
            )}
          </div>

          {error && (
            <p className="mt-4 rounded-lg border border-rose/40 bg-rose/10 px-3 py-2 text-sm text-rose">
              {error}
            </p>
          )}

          <button className="btn btn-primary mt-6 w-full" disabled={pending || !name.trim()}>
            {pending ? "Opening the studio…" : "Enter the studio"}
            {!pending && <ArrowRight className="h-4 w-4" />}
          </button>
          <p className="mt-3 text-center text-[0.7rem] text-muted">
            Offline-safe: works without an API key using the deterministic tutor.
          </p>
        </form>
      </section>

      <section id="curriculum" className="relative z-10 mx-auto max-w-6xl px-6 pb-20">
        <div className="flex flex-wrap items-end justify-between gap-4 border-t border-line-soft pt-10">
          <div>
            <p className="eyebrow">The graph</p>
            <h2 className="wordmark mt-2 text-3xl">
              Fifteen concepts, wired by prerequisites
            </h2>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-muted">
            Each concept carries curriculum excerpts, a difficulty prior, and
            prerequisite edges. The tutor will not skip a weak foundation.
          </p>
        </div>

        <div className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {loadingConcepts &&
            Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="surface h-36 animate-pulse p-5 opacity-60" />
            ))}

          {!loadingConcepts && concepts.length === 0 && (
            <div className="surface col-span-full p-6 text-sm text-muted">
              The curriculum API is unreachable. Start the FastAPI server on port
              8000 and refresh.
            </div>
          )}

          {concepts.map((concept, index) => (
            <button
              key={concept.id}
              type="button"
              onClick={() => {
                setSlug(concept.slug);
                document.querySelector("form")?.scrollIntoView({ behavior: "smooth", block: "center" });
              }}
              className="surface group animate-fade p-5 text-left transition hover:border-saffron/45 hover:bg-panel-2"
              style={{ animationDelay: `${index * 30}ms` }}
            >
              <div className="flex items-start justify-between gap-3">
                <span className="font-mono text-[0.65rem] tracking-[0.18em] text-muted">
                  {concept.chapter}
                </span>
                <BookOpen className="h-4 w-4 text-muted transition group-hover:text-saffron" />
              </div>
              <h3 className="wordmark mt-3 text-xl leading-tight">{concept.title}</h3>
              <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-muted">
                {concept.description}
              </p>
              <div className="mt-4 flex items-center gap-3">
                <div className="meter flex-1">
                  <span
                    className="bg-saffron/70"
                    style={{ width: `${Math.round(concept.difficulty * 100)}%` }}
                  />
                </div>
                <span className="text-[0.65rem] uppercase tracking-wider text-muted">
                  difficulty
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section id="method" className="relative z-10 border-t border-line-soft bg-ink-2/60">
        <div className="mx-auto max-w-6xl px-6 py-16">
          <p className="eyebrow">The method</p>
          <h2 className="wordmark mt-2 max-w-2xl text-3xl text-balance">
            A hint is only useful if it leaves evidence.
          </h2>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {[
              {
                step: "01",
                title: "Diagnose the foundation",
                body: "A prerequisite walk finds the weakest node before the tutor teaches the current chapter.",
              },
              {
                step: "02",
                title: "Guard the answer",
                body: "The adversarial critic reads every draft before a single token reaches the browser. Leaks are rewritten.",
              },
              {
                step: "03",
                title: "Mint the proof",
                body: "Assessments update BKT and FSRS, then hash the turn into a per-learner receipt chain.",
              },
            ].map((item) => (
              <article key={item.step} className="surface-raised p-6">
                <span className="font-mono text-xs tracking-[0.3em] text-saffron">{item.step}</span>
                <h3 className="wordmark mt-3 text-xl">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{item.body}</p>
              </article>
            ))}
          </div>
          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line-soft bg-panel/70 px-6 py-5">
            <p className="text-sm text-muted">
              Want to see the chain verify? Open the seeded demo room and run a
              teach-back.
            </p>
            <a className="btn btn-ghost" href={`/studio/${DEMO_SESSION}`}>
              Open demo room <ArrowRight className="h-4 w-4" />
            </a>
          </div>
        </div>
      </section>

      <footer className="relative z-10 mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-8 text-xs text-muted">
        <span>Apex Tutor · proof, not vibes</span>
        <span className="font-mono">RT-BKT · FSRS-6 · SHA-256 · pgvector</span>
      </footer>
    </main>
  );
}
