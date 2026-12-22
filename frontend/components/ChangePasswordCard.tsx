"use client";

import { useState } from "react";

import { changeOwnPassword } from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { BUTTON_PRIMARY, CARD, ERROR_TEXT, INPUT, LABEL } from "@/lib/ui";

/** Lets the signed-in person change their own password. A wrong current password counts as a failed sign-in. */
export function ChangePasswordCard() {
  const { token } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(event: { preventDefault: () => void }) {
    event.preventDefault();
    setError(null);
    setDone(false);
    if (next !== again) {
      setError("The two new passwords are not the same.");
      return;
    }
    setBusy(true);
    try {
      await changeOwnPassword(token, { current_password: current, new_password: next });
      setCurrent("");
      setNext("");
      setAgain("");
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not change the password. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={CARD}>
      <h2 className="text-sm font-medium">Change your password</h2>
      <form onSubmit={submit} className="space-y-3">
        <div className="space-y-1">
          <label htmlFor="pw-current" className={LABEL}>
            Current password
          </label>
          <input
            id="pw-current"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            className={INPUT}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="pw-new" className={LABEL}>
            New password
          </label>
          <input
            id="pw-new"
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(event) => setNext(event.target.value)}
            className={INPUT}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="pw-again" className={LABEL}>
            Repeat it
          </label>
          <input
            id="pw-again"
            type="password"
            autoComplete="new-password"
            value={again}
            onChange={(event) => setAgain(event.target.value)}
            className={INPUT}
          />
        </div>
        <p className="text-xs text-zinc-500">
          12 to 128 characters. The new password applies from your next sign-in; this session stays signed in until it ends.
        </p>
        {error && (
          <p role="alert" className={ERROR_TEXT}>
            {error}
          </p>
        )}
        {done && <p className="text-sm text-emerald-700 dark:text-emerald-400">Your password was changed.</p>}
        <button type="submit" disabled={busy} className={BUTTON_PRIMARY}>
          {busy ? "Changing..." : "Change password"}
        </button>
      </form>
    </section>
  );
}