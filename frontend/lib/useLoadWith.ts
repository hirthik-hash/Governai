"use client";

import { useEffect, useState } from "react";

import { ApiError } from "@/lib/api";
import type { LoadState } from "@/lib/useLoad";

interface Loaded<T, A> {
  key: number;
  arg: A;
  data: T | null;
  error: string | null;
}

/**
 * Like useLoad, but the fetcher also takes an argument (for example a request
 * id). While arg is null nothing is fetched. The result is stored with the
 * argument and reload counter it answers, so an older response is never shown
 * as the current one. Pass a stable fetcher (one imported from lib, not one
 * made inside a component).
 */
export function useLoadWith<A, T>(
  fetcher: (token: string, arg: A) => Promise<T>,
  token: string,
  arg: A | null,
): LoadState<T> {
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState<Loaded<T, A> | null>(null);

  useEffect(() => {
    if (arg === null) return;
    let cancelled = false;
    fetcher(token, arg)
      .then((data) => {
        if (!cancelled) setState({ key: reloadKey, arg, data, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          key: reloadKey,
          arg,
          data: null,
          error: err instanceof ApiError ? err.message : "Could not load this data.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [fetcher, token, arg, reloadKey]);

  const current = arg !== null && state !== null && state.key === reloadKey && state.arg === arg ? state : null;
  return {
    data: current?.data ?? null,
    error: current?.error ?? null,
    loading: arg !== null && current === null,
    reload: () => setReloadKey((n) => n + 1),
  };
}