"use client";

import { useSyncExternalStore } from "react";

import { API_BASE_URL } from "@/lib/config";

// Live updates (Phase 6). One WebSocket to the backend's /ws is shared by the whole app.
//
// The server sends HINTS ("something changed on topic X"), never data. This module turns
// each hint into a version number per topic. useLoad and useLoadWith refetch through the
// normal REST routes when the version of a topic they care about moves, so every
// permission check stays where it already is. Hints that arrive in a burst are merged
// (debounced) into one refetch.
//
// Connection rules: the token is sent as the first message, never put in the URL. A dropped
// connection is retried with backoff. After a reconnect, or a "resync" message from the
// server, every topic is bumped, because events may have been missed in the meantime.

export type LiveStatus = "off" | "connecting" | "live" | "offline";

/** Every topic the server announces, in the form useLoad takes. */
export const ALL_TOPICS = "requests|system";

const CLOSE_BAD_MESSAGE = 4400;
const CLOSE_UNAUTHENTICATED = 4401;
const CLOSE_BAD_ORIGIN = 4403;

const DEBOUNCE_MS = 250;
const WATCHDOG_MS = 10000;
const STALE_AFTER_MS = 70000; // the server pings every 25 seconds
const RETRY_DELAYS_MS = [1000, 2000, 5000, 10000, 30000];

let status: LiveStatus = "off";
const versions = new Map<string, number>([
  ["requests", 0],
  ["system", 0],
]);
const listeners = new Set<() => void>();
let dirty = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function notify(): void {
  listeners.forEach((listener) => listener());
}

function setStatus(next: LiveStatus): void {
  if (status === next) return;
  status = next;
  notify();
}

function bump(topics: Iterable<string>): void {
  for (const topic of topics) versions.set(topic, (versions.get(topic) ?? 0) + 1);
  notify();
}

function flush(): void {
  flushTimer = null;
  const topics = dirty;
  dirty = new Set<string>();
  bump(topics);
}

function markChanged(topic: string): void {
  dirty.add(topic);
  if (flushTimer === null) flushTimer = setTimeout(flush, DEBOUNCE_MS);
}

function bumpEverything(): void {
  bump(Array.from(versions.keys()));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function sumVersions(topicKey: string): number {
  let total = 0;
  for (const topic of topicKey.split("|")) total += versions.get(topic) ?? 0;
  return total;
}

/** A number that changes whenever any of the topics (joined with "|") has news. */
export function useLiveVersion(topicKey: string): number {
  return useSyncExternalStore(
    subscribe,
    () => sumVersions(topicKey),
    () => 0,
  );
}

export function useLiveStatus(): LiveStatus {
  return useSyncExternalStore(
    subscribe,
    () => status,
    () => "off" as LiveStatus,
  );
}

function socketUrl(): string {
  return `${API_BASE_URL.replace(/^http/, "ws")}/ws`;
}

/** Opens the shared connection for this token. Returns the function that closes it. */
export function startLive(token: string): () => void {
  let socket: WebSocket | null = null;
  let stopped = false;
  let attempt = 0;
  let everReady = false;
  let lastHeard = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  function handle(raw: unknown): void {
    if (typeof raw !== "string") return;
    let message: unknown;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (typeof message !== "object" || message === null) return;
    const { type, topic } = message as { type?: unknown; topic?: unknown };
    if (type === "ready") {
      attempt = 0;
      setStatus("live");
      if (everReady) bumpEverything(); // events may have been missed while offline
      everReady = true;
    } else if (type === "event" && typeof topic === "string") {
      markChanged(topic);
    } else if (type === "resync") {
      bumpEverything();
    }
  }

  function scheduleRetry(): void {
    if (stopped) return;
    const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
    attempt += 1;
    retryTimer = setTimeout(open, delay);
  }

  function open(): void {
    retryTimer = null;
    if (stopped) return;
    setStatus("connecting");
    let ws: WebSocket;
    try {
      ws = new WebSocket(socketUrl());
    } catch {
      setStatus("offline");
      scheduleRetry();
      return;
    }
    socket = ws;
    lastHeard = Date.now();
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "auth", token }));
    };
    ws.onmessage = (event: MessageEvent) => {
      lastHeard = Date.now();
      handle(event.data);
    };
    ws.onclose = (event: CloseEvent) => {
      if (socket === ws) socket = null;
      if (stopped) return;
      setStatus("offline");
      // 4400, 4401 and 4403 mean the server refused us (bad message, session over, origin not allowed).
      // Retrying cannot help.
      if (event.code === CLOSE_BAD_MESSAGE || event.code === CLOSE_UNAUTHENTICATED || event.code === CLOSE_BAD_ORIGIN) {
        return;
      }
      scheduleRetry();
    };
  }

  // A connection the network silently dropped never fires onclose, so check for silence.
  const watchdog = setInterval(() => {
    if (socket !== null && Date.now() - lastHeard > STALE_AFTER_MS) socket.close();
  }, WATCHDOG_MS);

  // Open a tick later, so React StrictMode's throwaway first mount never opens a socket.
  const startTimer = setTimeout(open, 0);

  return () => {
    stopped = true;
    clearTimeout(startTimer);
    if (retryTimer !== null) clearTimeout(retryTimer);
    clearInterval(watchdog);
    if (socket !== null) socket.close();
    socket = null;
    setStatus("off");
  };
}