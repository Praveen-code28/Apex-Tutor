"use client";

import { Gauge } from "@/components/icons";

interface ApexConfidenceSliderProps {
  id?: string;
  value: number;
  onChange: (value: number) => void;
  label?: string;
  disabled?: boolean;
  readout?: "primary" | "tertiary";
}

export function ApexConfidenceSlider({
  id = "apex-confidence",
  value,
  onChange,
  label = "How sure are you?",
  disabled = false,
  readout = "primary",
}: ApexConfidenceSliderProps) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="flex items-center gap-2 font-apex-label text-apex-label-lg text-apex-on-surface"
        >
          <Gauge className="h-4 w-4 text-apex-tertiary" />
          {label}
        </label>
        <span
          className={`rounded-apex-full px-2.5 py-0.5 font-apex-mono text-apex-mono-md tabular-nums ${
            readout === "primary"
              ? "bg-apex-primary-container text-apex-on-primary-container"
              : "bg-apex-tertiary-container text-apex-on-tertiary-container"
          }`}
        >
          {Math.round(value)}% Sure
        </span>
      </div>

      <div className="flex items-center gap-3">
        <span className="shrink-0 font-apex-label text-apex-label-md text-apex-on-surface-variant">
          Guessing
        </span>
        <input
          id={id}
          type="range"
          min={0}
          max={100}
          step={1}
          value={value}
          disabled={disabled}
          aria-label={label}
          className="apex-confidence w-full"
          onChange={(event) => onChange(Number(event.target.value))}
        />
        <span className="shrink-0 font-apex-label text-apex-label-md text-apex-on-surface-variant">
          Certain
        </span>
      </div>
    </div>
  );
}
