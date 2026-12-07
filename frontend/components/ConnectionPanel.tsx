"use client";

import { useEffect, useState } from "react";

import { ApiError, getCurrentUser, getHealth, login } from "@/lib/api";
import { API_BASE_URL } from "@/lib/config";
import { clearToken, saveToken } from "@/lib/session";
import type { CurrentUser } from "@/lib/types";
import { useToken } from "@/lib/useToken";

type Health = "checking" | "ok" | "down";

// The profile is stored together with the token it was fetched for, so a
// stale profile is never shown after the token changes.
interface Profile {
  token: string;
  user: CurrentUser | null;
}

const STATUS_STYLE: Record<Health, { dot: string; text: string }> = {
  checking: { dot: "bg-zinc-400", text: "Checking the backend…" },
  ok: { dot: "bg-emerald-500", text: "Backend reachable" },
  down: { dot: "bg-red-500", text: `Cannot reach the backend at ${API_BASE_URL}. Is it running?` },
};

export function ConnectionPanel() {
  const token = useToken();
  const [health, setHealth] = useState<Health>("checking");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getCurrentUser(token)
      .then((user) => {
        if (!cancelled) setProfile({ token, user });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // An expired or revoked token: drop it and fall back to the sign-in form.
        if (err instanceof ApiError && err.status === 401) clearToken();
        else setProfile({ token, user: null });
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleSubmit(event: { preventDefault: () => void }) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = await login(userId.trim(), password);
      if (!saveToken(result.access_token)) {
        setError("This browser blocked storing the session.");
      }
      setPassword("");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setError("Wrong user ID or password.");
      else if (err instanceof ApiError) setError(err.message);
      else setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const status = STATUS_STYLE[health];
  const profileForToken = token !== null && profile?.token === token ? profile : null;
  const loadingProfile = token !== null && profileForToken === null;

  return (
    <section className="space-y-6 rounded-lg border border-zinc-200 p-6 dark:border-zinc-800">
      <div className="flex items-center gap-3" aria-live="polite">
        <span className={`h-2.5 w-2.5 rounded-full ${status.dot}`} aria-hidden="true" />
        <span className="text-sm">{status.text}</span>
      </div>

      {token === null && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <label htmlFor="user-id" className="text-sm font-medium">
              User ID
            </label>
            <input
              id="user-id"
              value={userId}
              onChange={(event) => setUserId(event.target.value)}
              autoComplete="username"
              required
              maxLength={64}
              className="w-full rounded border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="password" className="text-sm font-medium">
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
              maxLength={1024}
              className="w-full rounded border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      )}

      {loadingProfile && <p className="text-sm">Loading your profile…</p>}

      {profileForToken && (
        <div className="space-y-4">
          {profileForToken.user ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-zinc-500">Name</dt>
              <dd>{profileForToken.user.name}</dd>
              <dt className="text-zinc-500">Department</dt>
              <dd>{profileForToken.user.department}</dd>
              <dt className="text-zinc-500">Job title</dt>
              <dd>{profileForToken.user.role}</dd>
              <dt className="text-zinc-500">Clearance</dt>
              <dd>{profileForToken.user.clearance_level}</dd>
              <dt className="text-zinc-500">API role</dt>
              <dd>{profileForToken.user.api_role}</dd>
            </dl>
          ) : (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              Could not load your profile.
            </p>
          )}
          <button
            type="button"
            onClick={clearToken}
            className="rounded border border-zinc-300 px-4 py-2 text-sm font-medium dark:border-zinc-700"
          >
            Sign out
          </button>
        </div>
      )}
    </section>
  );
}