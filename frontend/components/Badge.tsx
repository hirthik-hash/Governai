import { toneFor, type Tone } from "@/lib/format";

const TONES: Record<Tone, string> = {
  good: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  bad: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  warn: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  neutral: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
};

export function Badge({ value }: { value: unknown }) {
  const label = typeof value === "string" && value !== "" ? value : "-";
  return (
    <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${TONES[toneFor(value)]}`}>
      {label}
    </span>
  );
}