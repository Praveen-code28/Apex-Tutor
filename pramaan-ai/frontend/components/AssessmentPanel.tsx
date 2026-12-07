"use client";

import Link from "next/link";
import { useState } from "react";

import { ConfidenceSlider } from "@/components/ConfidenceSlider";
import { MarkdownMath } from "@/components/MarkdownMath";
import {
  ArrowRight,
  Check,
  ExternalLink,
  Loader,
  RotateCcw,
  Target,
  Trophy,
} from "@/components/icons";
import {
  ApiError,
  createAssessment,
  submitAssessment,
} from "@/lib/api";
import { pct, scorePct, scoreTone } from "@/lib/format";
import type { Assessment, AssessmentKind, Grading, SessionDetail } from "@/lib/types";

interface AssessmentPanelProps {
  session: SessionDetail;
  onGraded: (grading: Grading) => void;
}

function rubricValue(rubric: Record<string, unknown>, key: string): number | null {
  const value = rubric[key];
  return typeof value === "number" ? value : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function AssessmentPanel({ session, onGraded }: AssessmentPanelProps) {
  const [kind, setKind] = useState<AssessmentKind>("transfer");
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [response, setResponse] = useState("");
  const [confidence, setConfidence] = useState(0.6);
  const [generating, setGenerating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [grading, setGrading] = useState<Grading | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function generate(nextKind: AssessmentKind = kind) {
    setError(null);
    setGenerating(true);
    setGrading(null);
    setResponse("");
    try {
      const created = await createAssessment(session.id, nextKind);
      setAssessment(created);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create an assessment.");
    } finally {
      setGenerating(false);
    }
  }

  async function submit() {
    if (!assessment || !response.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await submitAssessment(
        session.id,
        assessment.id,
        response.trim(),
        confidence,
      );
      setGrading(result);
      onGraded(result);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Grading failed.");
    } finally {
      setSubmitting(false);
    }
  }

  const rubric = grading?.rubric ?? {};

  return (
    <section className="surface p-4">
      <div className="flex items-center justify-between">
        <h2 className="wordmark text-lg">Prove it</h2>
        <span className="pill">
          <Target className="h-3 w-3 text-saffron" />
          checkpoint
        </span>
      </div>
      <p className="mt-1.5 text-[0.72rem] leading-relaxed text-muted">
        A transfer task or a teach-back to a Novice AI peer updates BKT, FSRS,
        and the receipt chain.
      </p>

      {!grading && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg border border-line-soft bg-ink-2 p-1">
            {(
              [
                { id: "transfer", label: "Transfer" },
                { id: "teach_back", label: "Teach-back" },
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => {
                  setKind(option.id);
                  setAssessment(null);
                  setGrading(null);
                  setError(null);
                }}
                className={`rounded-md px-2 py-1.5 text-xs font-semibold transition ${
                  kind === option.id
                    ? "bg-saffron text-[#ffffff]"
                    : "text-muted hover:text-parchment"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          {!assessment && (
            <button
              type="button"
              className="btn btn-ghost mt-3 w-full"
              onClick={() => generate()}
              disabled={generating}
            >
              {generating ? <Loader className="h-4 w-4" /> : <Trophy className="h-4 w-4 text-saffron" />}
              {generating ? "Writing a prompt…" : "Generate a checkpoint"}
            </button>
          )}

          {assessment && (
            <div className="mt-3 animate-fade">
              <div className="rounded-lg border border-line-soft bg-ink-2/70 p-3">
                <p className="eyebrow text-[0.6rem]">
                  {assessment.kind === "transfer" ? "Transfer task" : "Teach-back · Novice AI"}
                </p>
                <p className="mt-1.5 text-[0.82rem] leading-relaxed text-parchment">
                  {assessment.prompt}
                </p>
              </div>

              <label className="mt-3 block">
                <span className="eyebrow">Your answer</span>
                <textarea
                  className="field mt-1.5 min-h-[104px] resize-y"
                  value={response}
                  onChange={(event) => setResponse(event.target.value)}
                  placeholder="Reason it out in your own words. The critic grades reasoning, not polish."
                  maxLength={8000}
                />
              </label>

              <div className="mt-2.5">
                <ConfidenceSlider
                  value={confidence}
                  onChange={setConfidence}
                  disabled={submitting}
                  compact
                  label="Confidence before grading"
                />
              </div>

              <button
                type="button"
                className="btn btn-primary mt-3 w-full"
                onClick={submit}
                disabled={submitting || response.trim().length < 4}
              >
                {submitting ? <Loader className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                {submitting ? "Grading & minting…" : "Submit for proof"}
              </button>
            </div>
          )}
        </>
      )}

      {grading && (
        <div className="mt-3 animate-rise space-y-3">
          <div className="flex items-center justify-between rounded-lg border border-line-soft bg-ink-2/70 px-3 py-2.5">
            <div>
              <p className="eyebrow">Score</p>
              <p className={`wordmark text-2xl leading-none ${scoreTone(grading.score)}`}>
                {scorePct(grading.score)}
              </p>
            </div>
            <div className="text-right">
              <p className="eyebrow">Hake gain</p>
              <p className="font-mono text-sm text-parchment">
                {grading.hake_gain >= 0 ? "+" : ""}
                {grading.hake_gain.toFixed(2)}
              </p>
            </div>
            <div className="text-right">
              <p className="eyebrow">Brier</p>
              <p className="font-mono text-sm text-parchment">{grading.brier.toFixed(3)}</p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[0.68rem]">
              <span className="text-muted">Mastery before</span>
              <span className="font-mono">{pct(grading.mastery_before)}</span>
            </div>
            <div className="meter mt-1 h-1.5">
              <span style={{ width: pct(grading.mastery_before), backgroundColor: "#0f766e" }} />
            </div>
            <div className="mt-2 flex items-center justify-between text-[0.68rem]">
              <span className="text-muted">Mastery after</span>
              <span className="font-mono">{pct(grading.mastery_after)}</span>
            </div>
            <div className="meter mt-1 h-1.5">
              <span style={{ width: pct(grading.mastery_after), backgroundColor: "#0f766e" }} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { label: "Accuracy", value: rubricValue(rubric, "accuracy") },
                { label: "Reasoning", value: rubricValue(rubric, "reasoning") },
                { label: "Transfer", value: rubricValue(rubric, "transfer") },
                { label: "Clarity", value: rubricValue(rubric, "clarity") },
              ] satisfies Array<{ label: string; value: number | null }>
            ).map((row) => (
              <div key={row.label} className="rounded-md border border-line-soft bg-ink-2/50 px-2.5 py-1.5">
                <p className="text-[0.6rem] uppercase tracking-wider text-muted">{row.label}</p>
                <p className="font-mono text-xs text-parchment">
                  {row.value == null ? "—" : scorePct(row.value)}
                </p>
              </div>
            ))}
          </div>

          <MarkdownMath
            text={grading.feedback}
            tone="dark"
            className="rounded-lg border border-line-soft bg-ink-2/50 p-3 text-[0.78rem] leading-relaxed text-parchment"
          />

          {stringList(rubric.strengths ?? grading.strengths).length > 0 && (
            <div>
              <p className="eyebrow text-[0.6rem]">Held up</p>
              <ul className="mt-1 space-y-1">
                {stringList(rubric.strengths ?? grading.strengths).slice(0, 3).map((item) => (
                  <li key={item} className="flex gap-1.5 text-[0.72rem] leading-relaxed text-teal">
                    <Check className="mt-0.5 h-3 w-3 shrink-0" /> {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {stringList(rubric.gaps ?? grading.gaps).length > 0 && (
            <div>
              <p className="eyebrow text-[0.6rem]">Next repair</p>
              <ul className="mt-1 space-y-1">
                {stringList(rubric.gaps ?? grading.gaps).slice(0, 3).map((item) => (
                  <li key={item} className="flex gap-1.5 text-[0.72rem] leading-relaxed text-rose">
                    <ArrowRight className="mt-0.5 h-3 w-3 shrink-0" /> {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-col gap-2">
            {grading.receipt && (
              <Link
                className="btn btn-ghost w-full justify-between"
                href={`/receipts/${grading.receipt.id}`}
              >
                <span className="flex items-center gap-2">
                  <Trophy className="h-4 w-4 text-saffron" />
                  Open proof receipt #{grading.receipt.seq}
                </span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            )}
            <button
              type="button"
              className="btn btn-quiet w-full"
              onClick={() => {
                setGrading(null);
                setAssessment(null);
                setResponse("");
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" /> Run another checkpoint
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="mt-3 rounded-lg border border-rose/40 bg-rose/10 px-2.5 py-2 text-[0.72rem] leading-relaxed text-rose">
          {error}
        </p>
      )}
    </section>
  );
}
