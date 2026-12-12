"use client";

import { useEffect, type ReactNode } from "react";

import { startLive } from "@/lib/live";

/** Keeps the live-update connection open for as long as someone is signed in. */
export function LiveProvider({ token, children }: { token: string; children: ReactNode }) {
  useEffect(() => startLive(token), [token]);
  return <>{children}</>;
}