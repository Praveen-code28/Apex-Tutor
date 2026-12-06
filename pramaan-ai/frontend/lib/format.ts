export function pct(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "—";
  return `${Math.round(clamp01(value) * 100)}%`;
}

/** Rubric/grade scores arrive on a 0–100 scale; mastery values are 0–1. */
export function scorePct(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "—";
  return `${Math.round(Math.max(0, Math.min(100, value)))}%`;
}

export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return "not scheduled";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "not scheduled";
  const diff = date.getTime() - Date.now();
  const days = Math.round(diff / 86_400_000);
  if (Math.abs(days) >= 1) {
    return days > 0 ? `in ${days} day${days === 1 ? "" : "s"}` : `${-days} day${days === -1 ? "" : "s"} ago`;
  }
  const hours = Math.round(diff / 3_600_000);
  if (Math.abs(hours) >= 1) {
    return hours > 0 ? `in ${hours} h` : `${-hours} h ago`;
  }
  const minutes = Math.round(diff / 60_000);
  return minutes > 0 ? `in ${minutes} min` : `${-minutes} min ago`;
}

export function shortHash(hash: string | null | undefined, size = 12): string {
  if (!hash) return "—";
  if (hash.length <= size * 2) return hash;
  return `${hash.slice(0, size)}…${hash.slice(-size)}`;
}

export function scoreTone(score: number): string {
  if (score >= 75) return "text-teal";
  if (score >= 45) return "text-saffron";
  return "text-rose";
}

export function confidenceLabel(value: number): string {
  if (value < 0.35) return "Mostly guessing";
  if (value < 0.6) return "Unsure";
  if (value < 0.8) return "Fairly sure";
  return "Confident";
}

