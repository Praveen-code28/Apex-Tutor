"use client";

import { confidenceLabel } from "@/lib/format";

interface ConfidenceSliderProps {
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  compact?: boolean;
  label?: string;
}

export function ConfidenceSlider({
  value,
  onChange,
  disabled = false,
  compact = false,
  label = "How sure are you?",
}: ConfidenceSliderProps) {
  const percent = Math.round(value * 100);

  return (
    <div className={compact ? "" : "rounded-xl border border-line-soft bg-ink-2/60 p-3.5"}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="eyebrow">{label}</span>
        <span className="font-mono text-sm text-parchment">
          {percent}%<span className="ml-2 text-[0.65rem] text-muted">{confidenceLabel(value)}</span>
        </span>
      </div>
      <input
        type="range"
        className="confidence-range mt-2.5"
        min={5}
        max={95}
        step={1}
        value={percent}
        disabled={disabled}
        aria-label={label}
        onChange={(event) => onChange(Number(event.target.value) / 100)}
      />
      {!compact && (
        <p className="mt-2 text-[0.68rem] leading-relaxed text-muted">
          Committing to a number before you answer is what makes the Brier
          calibration honest.
        </p>
      )}
    </div>
  );
}
