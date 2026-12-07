"use client";

import { useSyncExternalStore } from "react";

import { getServerToken, getToken, subscribe } from "@/lib/session";

/** The current login token, or null when signed out. Re-renders when it changes. */
export function useToken(): string | null {
  return useSyncExternalStore(subscribe, getToken, getServerToken);
}