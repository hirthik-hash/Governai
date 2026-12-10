import { stageLabel } from "@/lib/lifecycle";

const TONES: Record<string, string> = {
  in_progress: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  awaiting_approval: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  granted: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  denied: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  blocked: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300",
};

export function StageBadge({ stage }: { stage: string }) {
  const tone = TONES[stage] ?? TONES.in_progress;
  return (
    <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${tone}`}>{stageLabel(stage)}</span>
  );
}