"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { Compass } from "@/components/icons";
import { initials, percent } from "@/lib/apex";

export type ApexStep = "diagnostic" | "studio" | "transfer" | "teach" | "receipt";

const PHASES: Array<{ key: string; label: string; steps: ApexStep[] }> = [
  { key: "calibrate", label: "Calibrate", steps: ["diagnostic"] },
  { key: "studio", label: "Studio", steps: ["studio"] },
  { key: "prove", label: "Prove", steps: ["transfer", "teach"] },
  { key: "receipt", label: "Receipt", steps: ["receipt"] },
];

const STEP_LABEL: Record<ApexStep, string> = {
  diagnostic: "Pre-diagnostic calibration",
  studio: "Main studio",
  transfer: "Transfer test",
  teach: "Teach the Novice AI",
  receipt: "Proof of learning receipt",
};

interface ApexFlowHeaderProps {
  step: ApexStep;
  learnerName?: string | null;
  conceptTitle?: string | null;
  mastery?: number | null;
  children?: ReactNode;
}

export function ApexFlowHeader({
  step,
  learnerName,
  conceptTitle,
  mastery,
  children,
}: ApexFlowHeaderProps) {
  const activePhase = PHASES.findIndex((phase) => phase.steps.includes(step));
  const home = step === "diagnostic" ? "/" : "/learn";

  return (
    <header className="sticky top-0 z-30 border-b border-apex-outline-variant bg-apex-surface-lowest/90 backdrop-blur">
      <div className="mx-auto flex w-full max-w-[1400px] items-center gap-3 px-4 py-3 sm:px-6">
        <Link href={home} className="flex shrink-0 items-center gap-2.5" aria-label="Apex Tutor home">
          <span className="flex h-8 w-8 items-center justify-center rounded-apex-md bg-apex-primary text-apex-on-primary shadow-sm">
            <Compass className="h-4 w-4" />
          </span>
          <span className="hidden font-apex-headline text-apex-title-md text-apex-on-surface sm:inline">
            Apex Tutor
          </span>
        </Link>

        <span className="hidden h-6 w-px bg-apex-outline-variant md:block" />

        <nav className="hidden items-center gap-1 md:flex" aria-label="Learning flow progress">
          {PHASES.map((phase, index) => {
            const done = index < activePhase;
            const current = index === activePhase;
            return (
              <span key={phase.key} className="flex items-center gap-1">
                <span
                  className={`flex items-center gap-1.5 rounded-apex-full px-2.5 py-1 font-apex-label text-apex-label-md ${
                    current
                      ? "bg-apex-primary text-apex-on-primary"
                      : done
                        ? "bg-apex-primary-container text-apex-on-primary-container"
                        : "text-apex-on-surface-variant"
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded-apex-full text-[10px] tabular-nums ${
                      current
                        ? "bg-apex-on-primary/20"
                        : done
                          ? "bg-apex-primary/15"
                          : "bg-apex-surface-high"
                    }`}
                  >
                    {index + 1}
                  </span>
                  {phase.label}
                </span>
                {index < PHASES.length - 1 && (
                  <span
                    className={`h-px w-3 ${done ? "bg-apex-primary/40" : "bg-apex-outline-variant"}`}
                  />
                )}
              </span>
            );
          })}
        </nav>

        <span className="rounded-apex-full bg-apex-surface-low px-2.5 py-1 font-apex-label text-apex-label-md text-apex-on-surface-variant md:hidden">
          {STEP_LABEL[step]}
        </span>

        <div className="ml-auto flex items-center gap-2">
          {mastery != null && Number.isFinite(mastery) && (
            <span className="hidden items-center gap-1.5 rounded-apex-full border border-apex-primary/20 bg-apex-primary-container px-2.5 py-1 font-apex-label text-apex-label-md text-apex-on-primary-container sm:flex">
              <span className="h-1.5 w-1.5 rounded-apex-full bg-apex-primary" />
              Mastery {percent(mastery)}
            </span>
          )}
          {conceptTitle && (
            <span className="hidden max-w-[190px] truncate font-apex-body text-apex-body-md text-apex-on-surface-variant lg:inline">
              {conceptTitle}
            </span>
          )}
          {learnerName && (
            <span
              className="flex h-8 w-8 items-center justify-center rounded-apex-full border border-apex-outline-variant bg-apex-surface-low font-apex-label text-apex-label-md text-apex-on-surface"
              title={learnerName}
            >
              {initials(learnerName) || "A"}
            </span>
          )}
          {children}
        </div>
      </div>
    </header>
  );
}
