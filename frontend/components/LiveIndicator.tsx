"use client";

import { useLiveStatus } from "@/lib/live";

const COPY = {
  live: { dot: "bg-emerald-500", text: "Live updates on" },
  connecting: { dot: "bg-zinc-400", text: "Connecting for live updates..." },
  offline: { dot: "bg-amber-500", text: "Live updates offline. Use Refresh." },
} as const;

export function LiveIndicator() {
  const status = useLiveStatus();
  if (status === "off") return null;
  const copy = COPY[status];
  return (
    <div className="flex items-center gap-3" aria-live="polite">
      <span className={`h-2 w-2 shrink-0 rounded-full ${copy.dot}`} aria-hidden="true" />
      <span className="text-xs text-zinc-600 dark:text-zinc-400">{copy.text}</span>
    </div>
  );
}