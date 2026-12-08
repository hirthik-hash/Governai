"use client";

import { useEffect, useState } from "react";

import { getHealth } from "@/lib/api";
import { API_BASE_URL } from "@/lib/config";

type Health = "checking" | "ok" | "down";

export function BackendStatus({ compact = false }: { compact?: boolean }) {
  const [health, setHealth] = useState<Health>("checking");

  useEffect(() => {
    let cancelled = false;
    getHealth()
      .then(() => {
        if (!cancelled) setHealth("ok");
      })
      .catch(() => {
        if (!cancelled) setHealth("down");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const dot = health === "ok" ? "bg-emerald-500" : health === "down" ? "bg-red-500" : "bg-zinc-400";
  const text =
    health === "ok"
      ? "Backend reachable"
      : health === "down"
        ? compact
          ? "Backend unreachable"
          : `Cannot reach the backend at ${API_BASE_URL}. Is it running?`
        : "Checking the backend...";

  return (
    <div className="flex items-center gap-3" aria-live="polite">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
      <span className="text-sm">{text}</span>
    </div>
  );
}