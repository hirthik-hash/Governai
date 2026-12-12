"use client";

import { useEffect, useState } from "react";

import { ApiError } from "@/lib/api";
import { ALL_TOPICS, useLiveVersion } from "@/lib/live";

export interface LoadState<T> {
  data: T | null;
  error: string | null;
  /** True only while there is nothing to show yet. A refetch keeps the previous data on screen. */
  loading: boolean;
  reload: () => void;
}

interface Loaded<T> {
  token: string;
  key: string;
  data: T | null;
  error: string | null;
}

/**
 * Loads data with the signed-in token, and loads it again when the server announces a
 * change on one of the live topics (pass a narrower list, joined with "|", to refetch
 * less often). While a refetch is in flight the previous data stays on screen, so live
 * updates never flicker. Pass a stable function (one imported from lib, not one made
 * inside a component).
 */
export function useLoad<T>(
  fetcher: (token: string) => Promise<T>,
  token: string,
  enabled: boolean = true,
  live: string = ALL_TOPICS,
): LoadState<T> {
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState<Loaded<T> | null>(null);
  const liveVersion = useLiveVersion(live);
  const key = `${reloadKey}:${liveVersion}`;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetcher(token)
      .then((data) => {
        if (!cancelled) setState({ token, key, data, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof ApiError ? err.message : "Could not load this data.";
        setState((previous) => ({
          token,
          key,
          data: previous !== null && previous.token === token ? previous.data : null,
          error: message,
        }));
      });
    return () => {
      cancelled = true;
    };
  }, [fetcher, token, enabled, key]);

  const usable = state !== null && state.token === token ? state : null;
  return {
    data: usable?.data ?? null,
    error: usable !== null && usable.key === key ? usable.error : null,
    loading: enabled && usable === null,
    reload: () => setReloadKey((n) => n + 1),
  };
}