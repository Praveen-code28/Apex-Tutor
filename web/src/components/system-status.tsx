"use client";

import { Activity, Clock, Database, Radio, Server } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * Global status strip.
 *
 * Polls the read-only `/api/status` BFF route and renders the three facts the
 * shell can prove: the API answers, Postgres answers, Redis answers. The clock
 * is client-only so the server and the first client render agree.
 */

type Probe = {
  api: boolean;
  database: boolean;
  redis: boolean;
  environment: string | null;
  checkedAt: string | null;
};

type Tone = "up" | "down" | "unknown";

function toneOf(probe: Probe | null, key: "api" | "database" | "redis"): Tone {
  if (!probe) return "unknown";
  return probe[key] ? "up" : "down";
}

const DOT: Record<Tone, string> = {
  up: "bg-signal",
  down: "bg-breach",
  unknown: "bg-muted/40",
};

const LABEL: Record<Tone, string> = {
  up: "text-paper/80",
  down: "text-breach",
  unknown: "text-muted/50",
};

function Indicator({
  label,
  tone,
  icon: Icon,
}: {
  label: string;
  tone: Tone;
  icon: typeof Activity;
}) {
  return (
    <span
      className="flex items-center gap-1.5"
      title={`${label}: ${tone === "unknown" ? "checking" : tone}`}
    >
      <span className="relative flex size-1.5 shrink-0">
        {tone === "up" ? (
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-signal/50" />
        ) : null}
        <span
          className={`relative inline-flex size-1.5 rounded-full ${DOT[tone]}`}
        />
      </span>
      <Icon
        aria-hidden
        className="hidden size-3 text-muted/40 sm:block"
        strokeWidth={1.5}
      />
      <span
        className={`font-mono text-[9px] uppercase tracking-[0.16em] ${LABEL[tone]}`}
      >
        {label}
      </span>
    </span>
  );
}

export function SystemStatus() {
  const [probe, setProbe] = useState<Probe | null>(null);
  const [clock, setClock] = useState("--:--:--");

  useEffect(() => {
    let alive = true;

    const load = async () => {
      try {
        const response = await fetch("/api/status", { cache: "no-store" });
        if (!response.ok) throw new Error("status probe failed");
        const payload = (await response.json()) as Probe;
        if (alive) setProbe(payload);
      } catch {
        if (alive) {
          setProbe({
            api: false,
            database: false,
            redis: false,
            environment: null,
            checkedAt: null,
          });
        }
      }
    };

    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const pad = (value: number) => value.toString().padStart(2, "0");
      setClock(
        `${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())}`,
      );
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  const summary = probe
    ? `API ${probe.api ? "up" : "down"}, database ${probe.database ? "up" : "down"}, redis ${probe.redis ? "up" : "down"}`
    : "checking service status";

  return (
    <header className="sticky top-0 z-50 flex h-8 w-full items-center justify-between gap-4 border-b border-rule bg-ink/90 px-3 backdrop-blur-sm sm:px-5">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid size-4 shrink-0 place-items-center border border-rule bg-vault font-mono text-[8px] text-signal">
          AP
        </span>
        <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-paper/90">
          AegisPass
        </span>
        <span aria-hidden className="h-3 w-px bg-rule" />
        <span className="hidden font-mono text-[9px] uppercase tracking-[0.18em] text-muted/60 sm:inline">
          Control plane
        </span>
        <span className="hidden border border-rule bg-vault px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.16em] text-muted/70 md:inline">
          {probe?.environment ?? "local"}
        </span>
        <span className="hidden border border-signal/25 bg-signal/5 px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.16em] text-signal/80 lg:inline">
          Phase 05
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-3 sm:gap-4">
        <span className="sr-only" role="status" aria-live="polite">
          {summary}
        </span>
        <Indicator label="API" tone={toneOf(probe, "api")} icon={Server} />
        <Indicator label="DB" tone={toneOf(probe, "database")} icon={Database} />
        <Indicator label="Redis" tone={toneOf(probe, "redis")} icon={Radio} />
        <span aria-hidden className="h-3 w-px bg-rule" />
        <span className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-muted/70 tnum">
          <Clock aria-hidden className="size-3 text-muted/40" strokeWidth={1.5} />
          {clock}
          <span className="text-muted/40">UTC</span>
        </span>
      </div>
    </header>
  );
}
