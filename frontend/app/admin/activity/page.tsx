"use client";

import { useEffect, useState } from "react";

import { Field } from "@/components/Field";
import { listAdminActivity } from "@/lib/admin-api";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatTime, humanize } from "@/lib/format";
import type { AdminAction, AdminActivity } from "@/lib/types";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT, INPUT } from "@/lib/ui";

const PAGE_SIZE = 25;

const ACTION_LABELS: Record<string, string> = {
  user_created: "Added a person",
  user_edited: "Edited a person",
  role_changed: "Changed a role",
  password_reset: "Reset a password",
  password_changed: "Changed their own password",
  resource_created: "Added a resource",
  resource_edited: "Edited a resource",
};

function show(value: unknown): string {
  if (value === undefined || value === null || value === "") return "none";
  return String(value);
}

/** A short plain-language summary of what changed. Never contains a password: the server does not log one. */
function describe(action: AdminAction): string {
  const changes = action.details["changes"];
  if (typeof changes === "object" && changes !== null) {
    return Object.entries(changes as Record<string, unknown>)
      .map(([field, pair]) => {
        const [before, after] = Array.isArray(pair) ? pair : [undefined, undefined];
        return `${humanize(field)}: ${show(before)} -> ${show(after)}`;
      })
      .join("; ");
  }
  if (action.action === "password_reset") {
    return action.details["generated"] === true ? "A new password was generated" : "A password was set";
  }
  if (action.action === "password_changed") return "-";
  const facts = Object.entries(action.details)
    .filter(([, value]) => value !== "" && value !== null && typeof value !== "object")
    .map(([key, value]) => `${humanize(key)}: ${show(value)}`);
  return facts.length > 0 ? facts.join("; ") : "-";
}

interface Loaded {
  key: string;
  data: AdminActivity | null;
  error: string | null;
}

export default function AdminActivityPage() {
  const { token, user } = useAuth();
  const isAdmin = user.api_role === "admin";
  const [offset, setOffset] = useState(0);
  const [draft, setDraft] = useState("");
  const [target, setTarget] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const key = `${offset}|${target}|${refresh}`;

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    listAdminActivity(token, { limit: PAGE_SIZE, offset, target_id: target })
      .then((data) => {
        if (!cancelled) setLoaded({ key, data, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoaded({ key, data: null, error: err instanceof ApiError ? err.message : "Could not load the activity log." });
      });
    return () => {
      cancelled = true;
    };
  }, [token, isAdmin, key, offset, target]);

  if (!isAdmin) {
    return (
      <div className="max-w-2xl space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Admin activity</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">The admin activity log is only available to administrators.</p>
      </div>
    );
  }

  const current = loaded !== null && loaded.key === key ? loaded : null;
  const items = current?.data?.items ?? [];
  const total = current?.data?.count ?? 0;

  function apply(event: { preventDefault: () => void }) {
    event.preventDefault();
    setOffset(0);
    setTarget(draft.trim());
  }

  function clear() {
    setDraft("");
    setOffset(0);
    setTarget("");
  }

  return (
    <div className="max-w-6xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Admin activity</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Every change administrators make to people and resources, newest first, with the value before and after. Passwords are
          never recorded. Entries cannot be edited or removed.
        </p>
      </header>

      <form onSubmit={apply} className={CARD}>
        <Field id="filter-id" label="Filter by ID">
          <input
            id="filter-id"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="A person or resource ID"
            maxLength={64}
            className={INPUT}
          />
        </Field>
        <div className="flex flex-wrap gap-3">
          <button type="submit" className={BUTTON_PRIMARY}>
            Apply
          </button>
          <button type="button" onClick={clear} className={BUTTON_SECONDARY}>
            Clear
          </button>
          <button type="button" onClick={() => setRefresh((n) => n + 1)} className={BUTTON_SECONDARY}>
            Refresh
          </button>
        </div>
      </form>

      {current === null && <p className="text-sm">Loading...</p>}
      {current?.error && (
        <p role="alert" className={ERROR_TEXT}>
          {current.error}
        </p>
      )}
      {current?.data && items.length === 0 && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">No changes have been recorded{target ? " for that ID" : " yet"}.</p>
      )}
      {items.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900">
                <tr>
                  <th className="px-3 py-2 font-medium">Time</th>
                  <th className="px-3 py-2 font-medium">Who</th>
                  <th className="px-3 py-2 font-medium">What happened</th>
                  <th className="px-3 py-2 font-medium">About</th>
                  <th className="px-3 py-2 font-medium">Details</th>
                </tr>
              </thead>
              <tbody>
                {items.map((action) => (
                  <tr key={action.id} className="border-t border-zinc-200 dark:border-zinc-800">
                    <td className="whitespace-nowrap px-3 py-2">{formatTime(action.timestamp)}</td>
                    <td className="px-3 py-2">{action.actor_user_id}</td>
                    <td className="px-3 py-2">{ACTION_LABELS[action.action] ?? humanize(action.action)}</td>
                    <td className="min-w-[10rem] px-3 py-2 break-words">
                      {action.target_type} {action.target_id}
                    </td>
                    <td className="px-3 py-2">{describe(action)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              className={BUTTON_SECONDARY}
            >
              Newer
            </button>
            <button
              type="button"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
              className={BUTTON_SECONDARY}
            >
              Older
            </button>
            <span className="text-zinc-500">
              Showing {offset + 1} to {Math.min(offset + PAGE_SIZE, total)} of {total}
            </span>
          </div>
        </>
      )}
    </div>
  );
}