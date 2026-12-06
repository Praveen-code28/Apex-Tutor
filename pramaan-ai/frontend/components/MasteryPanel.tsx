"use client";

import { CalendarClock, Gauge } from "@/components/icons";
import { formatDate, formatRelative, pct } from "@/lib/format";
import type { Learner, Mastery } from "@/lib/types";

interface MasteryPanelProps {
  mastery: Mastery;
  learner: Learner;
}

function Ring({ value }: { value: number }) {
  const size = 132;
  const stroke = 9;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - Math.max(0, Math.min(1, value)));

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id="mastery-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f2a33c" />
            <stop offset="100%" stopColor="#4fd1b8" />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#1a2438"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="url(#mastery-ring)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 700ms cubic-bezier(0.22,1,0.36,1)" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="wordmark text-3xl leading-none">{pct(value)}</span>
        <span className="eyebrow mt-1.5">mastery</span>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-lg border border-line-soft bg-ink-2/60 px-3 py-2.5">
      <p className="eyebrow text-[0.6rem]">{label}</p>
      <p className="mt-1 font-mono text-sm text-parchment">{value}</p>
      {hint && <p className="mt-0.5 text-[0.62rem] leading-tight text-muted">{hint}</p>}
    </div>
  );
}

export function MasteryPanel({ mastery, learner }: MasteryPanelProps) {
  const brier = mastery.brier ?? learner.brier_score;
  const calibration = Math.max(0, 1 - (brier ?? 0));

  return (
    <section className="surface p-4">
      <div className="flex items-center justify-between">
        <h2 className="wordmark text-lg">Live mastery</h2>
        <span className="pill">
          <Gauge className="h-3 w-3 text-teal" />
          RT-BKT
        </span>
      </div>

      <div className="mt-4 flex items-center gap-4">
        <Ring value={mastery.composite} />
        <div className="min-w-0 flex-1 space-y-2.5">
          {[
            { label: "Knowledge", value: mastery.p_known, color: "#6aa8ff" },
            { label: "Recall", value: mastery.retrievability, color: "#4fd1b8" },
            { label: "Calibration", value: calibration, color: "#f2a33c" },
          ].map((row) => (
            <div key={row.label}>
              <div className="flex items-center justify-between text-[0.68rem]">
                <span className="text-muted">{row.label}</span>
                <span className="font-mono text-parchment">{pct(row.value)}</span>
              </div>
              <div className="meter mt-1 h-1.5">
                <span style={{ width: pct(row.value), backgroundColor: row.color }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Stat
          label="Brier error"
          value={brier == null ? "—" : brier.toFixed(3)}
          hint={
            learner.brier_n > 0
              ? `mean over ${learner.brier_n} forecast${learner.brier_n === 1 ? "" : "s"}`
              : "no forecasts yet"
          }
        />
        <Stat
          label="Stability"
          value={`${mastery.stability.toFixed(1)} d`}
          hint="FSRS memory half-life"
        />
        <Stat
          label="Reviews"
          value={String(mastery.reps)}
          hint={`${mastery.lapses} lapse${mastery.lapses === 1 ? "" : "s"}`}
        />
        <Stat
          label="Transfer"
          value={mastery.transfer == null ? "—" : pct(mastery.transfer)}
          hint={
            mastery.teachback == null
              ? "teach-back not sampled"
              : `teach-back ${pct(mastery.teachback)}`
          }
        />
      </div>

      <div className="mt-3 flex items-start gap-2 rounded-lg border border-line-soft bg-ink-2/50 px-3 py-2.5">
        <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-saffron" />
        <div className="min-w-0">
          <p className="text-[0.68rem] uppercase tracking-wider text-muted">Next review</p>
          <p className="mt-0.5 text-sm text-parchment">
            {mastery.due_at ? formatRelative(mastery.due_at) : "after the first assessment"}
          </p>
          <p className="text-[0.62rem] text-muted">{formatDate(mastery.due_at)}</p>
        </div>
      </div>
    </section>
  );
}
