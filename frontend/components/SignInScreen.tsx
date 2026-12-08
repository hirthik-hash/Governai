"use client";

import { useState } from "react";

import { BackendStatus } from "@/components/BackendStatus";
import { ApiError, login } from "@/lib/api";
import { saveToken } from "@/lib/session";

export function SignInScreen() {
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-8 px-6 py-16">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">GovernAI</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          FSM-governed access decisions. The AI advises; the FSM decides.
        </p>
      </header>

      <section className="space-y-6 rounded-lg border border-zinc-200 p-6 dark:border-zinc-800">
        <BackendStatus />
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
            {busy ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}