"use client";

import { useEffect, useState } from "react";

/**
 * Inline status summary for the approval desk header.
 *
 * Polls the read-only `/api/status` BFF route and reports the three facts the
 * shell can prove: the API answers, Postgres answers, Redis answers. A failed
 * probe is a fact too, so down is never hidden.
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

const TEXT: Record<Tone, string> = {
  up: "text-ink",
  down: "text-seal",
  unknown: "text-slate",
};

const MARK: Record<Tone, string> = {
  up: "border-ink bg-ink",
  down: "border-seal bg-seal",
  unknown: "border-slate bg-transparent",
};

function Indicator({ label, tone }: { label: string; tone: Tone }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden className={`size-1.5 border ${MARK[tone]}`} />
      <span className={TEXT[tone]}>{label}</span>
      <span className="sr-only">
        {tone === "up"
          ? "reachable"
          : tone === "down"
            ? "unreachable"
            : "checking"}
      </span>
    </span>
  );
}

export function SystemStatus() {
  const [probe, setProbe] = useState<Probe | null>(null);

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

  const summary = probe
    ? `API ${probe.api ? "up" : "down"}, database ${probe.database ? "up" : "down"}, Redis ${probe.redis ? "up" : "down"}`
    : "checking service status";

  return (
    <span
      role="status"
      aria-live="polite"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 type-small text-slate"
    >
      <span className="sr-only">{summary}</span>
      <Indicator label="API" tone={toneOf(probe, "api")} />
      <Indicator label="DB" tone={toneOf(probe, "database")} />
      <Indicator label="Redis" tone={toneOf(probe, "redis")} />
    </span>
  );
}
