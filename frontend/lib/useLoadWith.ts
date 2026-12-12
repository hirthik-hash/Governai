"use client";

import { useEffect, useState } from "react";

import { ApiError } from "@/lib/api";
import { ALL_TOPICS, useLiveVersion } from "@/lib/live";
import type { LoadState } from "@/lib/useLoad";

interface Loaded<T, A> {
  token: string;
  arg: A;
  key: string;
  data: T | null;
  error: string | null;
}

/**
 * Like useLoad, but the fetcher also takes an argument (for example a request id).
 * While arg is null nothing is fetched. Data is only ever shown for the argument it
 * was loaded for, so changing the argument never shows another request's data, but a
 * refetch for the SAME argument (a live update) keeps the current data on screen.
 */
export function useLoadWith<A, T>(
  fetcher: (token: string, arg: A) => Promise<T>,
  token: string,
  arg: A | null,
  live: string = ALL_TOPICS,
): LoadState<T> {
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState<Loaded<T, A> | null>(null);
  const liveVersion = useLiveVersion(live);
  const key = `${reloadKey}:${liveVersion}`;

  useEffect(() => {
    if (arg === null) return;
    let cancelled = false;
    fetcher(token, arg)
      .then((data) => {
        if (!cancelled) setState({ token, arg, key, data, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof ApiError ? err.message : "Could not load this data.";
        setState((previous) => ({
          token,
          arg,
          key,
          data: previous !== null && previous.token === token && previous.arg === arg ? previous.data : null,
          error: message,
        }));
      });
    return () => {
      cancelled = true;
    };
  }, [fetcher, token, arg, key]);

  const usable = state !== null && state.token === token && state.arg === arg ? state : null;
  return {
    data: usable?.data ?? null,
    error: usable !== null && usable.key === key ? usable.error : null,
    loading: arg !== null && usable === null,
    reload: () => setReloadKey((n) => n + 1),
  };
}