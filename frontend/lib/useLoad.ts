"use client";

import { useEffect, useState } from "react";

import { ApiError } from "@/lib/api";

export interface LoadState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

interface Loaded<T> {
  key: number;
  data: T | null;
  error: string | null;
}

/**
 * Loads data with the signed-in token. Pass a stable function (one imported from
 * lib/api, not one made inside a component). The result is stored with the reload
 * counter it answers, so an older response is never shown as the current one.
 */
export function useLoad<T>(
  fetcher: (token: string) => Promise<T>,
  token: string,
  enabled: boolean = true,
): LoadState<T> {
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState<Loaded<T> | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetcher(token)
      .then((data) => {
        if (!cancelled) setState({ key: reloadKey, data, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          key: reloadKey,
          data: null,
          error: err instanceof ApiError ? err.message : "Could not load this data.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [fetcher, token, enabled, reloadKey]);

  const current = state !== null && state.key === reloadKey ? state : null;
  return {
    data: current?.data ?? null,
    error: current?.error ?? null,
    loading: enabled && current === null,
    reload: () => setReloadKey((n) => n + 1),
  };
}