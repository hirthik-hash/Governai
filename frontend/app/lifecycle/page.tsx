"use client";

import Link from "next/link";
import { useState } from "react";

import { Badge } from "@/components/Badge";
import { StageBadge } from "@/components/StageBadge";
import { useAuth } from "@/lib/auth-context";
import { resourceLabel } from "@/lib/demo-resources";
import { formatTime, humanize } from "@/lib/format";
import { listLifecycle, STAGES } from "@/lib/lifecycle";
import { BUTTON_SECONDARY, CARD, ERROR_TEXT, INPUT, LABEL } from "@/lib/ui";
import { useLoadWith } from "@/lib/useLoadWith";

const LIMITS = [50, 100, 250, 500];

export default function LifecyclePage() {
  const { token, user } = useAuth();
  const isAdmin = user.api_role === "admin";
  const [limit, setLimit] = useState(100);
  const [filter, setFilter] = useState("all");
  const lifecycle = useLoadWith(listLifecycle, token, limit);

  const data = lifecycle.data;
  const items = data?.items ?? [];
  const shown = filter === "all" ? items : items.filter((item) => item.stage === filter);
  const total = data?.total ?? 0;

  return (
    <div className="max-w-5xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Workflow lifecycle</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {isAdmin
              ? "Where every request stands in the governance workflow, newest activity first."
              : "Where each of your requests stands in the governance workflow, newest activity first."}
          </p>
        </div>
        <button type="button" onClick={lifecycle.reload} className={BUTTON_SECONDARY}>
          Refresh
        </button>
      </header>

      {lifecycle.loading && <p className="text-sm">Loading...</p>}
      {lifecycle.error && (
        <p role="alert" className={ERROR_TEXT}>
          {lifecycle.error}
        </p>
      )}

      {data && (
        <>
          <section className={CARD} aria-label="Stages">
            <div
              role="img"
              aria-label={STAGES.map((s) => `${s.label}: ${data.stage_counts[s.id] ?? 0}`).join(", ")}
              className="flex h-3 overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800"
            >
              {STAGES.map((s) => {
                const count = data.stage_counts[s.id] ?? 0;
                if (count === 0 || total === 0) return null;
                return <div key={s.id} className={s.bar} style={{ width: `${(count / total) * 100}%` }} />;
              })}
            </div>

            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <button
                type="button"
                aria-pressed={filter === "all"}
                onClick={() => setFilter("all")}
                className={`rounded-lg border px-3 py-2 text-left text-sm ${
                  filter === "all"
                    ? "border-zinc-900 bg-zinc-50 dark:border-zinc-100 dark:bg-zinc-900"
                    : "border-zinc-200 dark:border-zinc-800"
                }`}
              >
                <span className="block text-xs text-zinc-500">All requests</span>
                <span className="text-xl font-semibold">{total}</span>
              </button>
              {STAGES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={filter === s.id}
                  onClick={() => setFilter(s.id)}
                  title={s.hint}
                  className={`rounded-lg border px-3 py-2 text-left text-sm ${
                    filter === s.id
                      ? "border-zinc-900 bg-zinc-50 dark:border-zinc-100 dark:bg-zinc-900"
                      : "border-zinc-200 dark:border-zinc-800"
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-xs text-zinc-500">
                    <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${s.bar}`} />
                    {s.label}
                  </span>
                  <span className="text-xl font-semibold">{data.stage_counts[s.id] ?? 0}</span>
                </button>
              ))}
            </div>
          </section>

          {total === 0 && (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {isAdmin
                ? "No request has entered the workflow yet."
                : "You have no requests in the workflow yet. Submit one from New request."}
            </p>
          )}

          {total > 0 && shown.length === 0 && (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">No requests at this stage.</p>
          )}

          {shown.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-left text-sm">
                <thead className="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900">
                  <tr>
                    <th className="px-3 py-2 font-medium">Updated</th>
                    <th className="px-3 py-2 font-medium">Request</th>
                    <th className="px-3 py-2 font-medium">User</th>
                    <th className="px-3 py-2 font-medium">Resource</th>
                    <th className="px-3 py-2 font-medium">Stage</th>
                    <th className="px-3 py-2 font-medium">State</th>
                    <th className="px-3 py-2 font-medium">Steps</th>
                    <th className="px-3 py-2 font-medium">Decision</th>
                    <th className="px-3 py-2 font-medium">
                      <span className="sr-only">Links</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((item) => (
                    <tr key={item.request_id} className="border-t border-zinc-200 dark:border-zinc-800">
                      <td className="whitespace-nowrap px-3 py-2">{formatTime(item.updated_at)}</td>
                      <td className="break-all px-3 py-2">{item.request_id}</td>
                      <td className="px-3 py-2">{item.user_id ?? "-"}</td>
                      <td className="px-3 py-2">{item.resource_id ? resourceLabel(item.resource_id) : "-"}</td>
                      <td className="px-3 py-2">
                        <StageBadge stage={item.stage} />
                      </td>
                      <td className="px-3 py-2">{item.current_state ? humanize(item.current_state) : "-"}</td>
                      <td className="px-3 py-2">{item.steps}</td>
                      <td className="px-3 py-2">
                        <Badge value={item.final_decision} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <Link href={`/console?request=${encodeURIComponent(item.request_id)}`} className="underline">
                          Path
                        </Link>
                        {item.stage === "awaiting_approval" && (
                          <>
                            {" "}
                            <Link href="/approvals" className="underline">
                              Review
                            </Link>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-end justify-between gap-4">
            <p className="max-w-xl text-xs text-zinc-500">
              {data.count < data.total ? `Showing the newest ${data.count} of ${data.total}. ` : ""}
              Requests that only asked for clarification, or failed before the workflow began, are not listed.
            </p>
            <div className="space-y-1">
              <label htmlFor="lifecycle-limit" className={LABEL}>
                Show up to
              </label>
              <select
                id="lifecycle-limit"
                value={limit}
                onChange={(event) => setLimit(Number(event.target.value))}
                className={INPUT}
              >
                {LIMITS.map((n) => (
                  <option key={n} value={n}>
                    {n} requests
                  </option>
                ))}
              </select>
            </div>
          </div>
        </>
      )}
    </div>
  );
}