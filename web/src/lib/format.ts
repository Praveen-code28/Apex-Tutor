/**
 * Deterministic formatters.
 *
 * Server and client must render byte-identical text or React reports a
 * hydration mismatch, so nothing here depends on the host locale or timezone.
 * Timestamps are always shown in UTC, which is also what the audit trail uses.
 */

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

export function formatDateTime(value: string | null, fallback = "—"): string {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return `${pad(date.getUTCDate())} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}, ${pad(
    date.getUTCHours(),
  )}:${pad(date.getUTCMinutes())} UTC`;
}

function groupThousands(value: number): string {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * Render integer minor units. Assumes a two-decimal currency, which covers
 * every settlement currency currently offered by the API.
 */
export function formatMoney(minor: number, currency: string): string {
  const sign = minor < 0 ? "-" : "";
  const absolute = Math.abs(minor);
  const whole = Math.floor(absolute / 100);
  const fraction = absolute % 100;
  return `${sign}${currency} ${groupThousands(whole)}.${pad(fraction)}`;
}
