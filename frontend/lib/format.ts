import type { LooseRecord } from "@/lib/types";

/** Shows any record value as short text; blank values become a dash. */
export function text(value: unknown): string {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

export function field(record: LooseRecord, key: string): string {
  return text(record[key]);
}

/** "final_fsm_state" becomes "Final fsm state". */
export function humanize(key: string): string {
  const spaced = key.replace(/_/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** ISO timestamps become local date and time; anything else is shown as it is. */
export function formatTime(value: unknown): string {
  if (typeof value !== "string" || value === "") return "-";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

// A ratio up to 1 is shown as a percentage; a larger number is assumed to be a percentage already.
export function percent(rate: number): string {
  const value = rate <= 1 ? rate * 100 : rate;
  return `${value.toFixed(1)}%`;
}

export type Tone = "good" | "bad" | "warn" | "neutral";

/** Colour for a decision, status or risk level. The text is always shown too. */
export function toneFor(value: unknown): Tone {
  const v = typeof value === "string" ? value.toLowerCase() : "";
  if (v.includes("grant") || v.includes("approv") || v === "low" || v === "healthy" || v === "grounded") return "good";
  if (v.includes("den") || v.includes("reject") || v.includes("block") || v === "error" || v === "unhealthy" || v === "high" || v === "critical") {
    return "bad";
  }
  if (v.includes("escalat") || v.includes("pending") || v.includes("clarif") || v === "medium" || v === "not grounded") return "warn";
  return "neutral";
}