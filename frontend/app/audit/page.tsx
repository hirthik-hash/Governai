"use client";

import Link from "next/link";
import { Fragment, useEffect, useState } from "react";

import { Badge } from "@/components/Badge";
import { RecordDetails } from "@/components/RecordDetails";
import { ApiError, getAuditSummary, listAudit } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useLiveVersion } from "@/lib/live";
import { field, formatTime } from "@/lib/format";
import type { AuditFilters, AuditList, AuditSortKey, AuditSummary } from "@/lib/types";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT, INPUT, LABEL } from "@/lib/ui";

const SORT_OPTIONS: { value: AuditSortKey; label: string }[] = [
  { value: "timestamp", label: "Time" },
  { value: "request_id", label: "Request ID" },
  { value: "user_id", label: "User" },
  { value: "risk_score", label: "Risk score" },
  { value: "risk_level", label: "Risk level" },
  { value: "final_decision", label: "Decision" },
];

interface Draft {
  user_id: string;
  final_decision: string;
  risk_level: string;
  start_date: string;
  end_date: string;
  sort_by: AuditSortKey;
  descending: boolean;
}

const EMPTY_DRAFT: Draft = {
  user_id: "",
  final_decision: "",
  risk_level: "",
  start_date: "",
  end_date: "",
  sort_by: "timestamp",
  descending: true,
};

function toFilters(draft: Draft): AuditFilters {
  const filters: AuditFilters = { sort_by: draft.sort_by, descending: draft.descending };
  if (draft.user_id.trim() !== "") filters.user_id = draft.user_id.trim();
  if (draft.final_decision.trim() !== "") filters.final_decision = draft.final_decision.trim();
  if (draft.risk_level.trim() !== "") filters.risk_level = draft.risk_level.trim();
  if (draft.start_date !== "") filters.start_date = draft.start_date;
  if (draft.end_date !== "") filters.end_date = draft.end_date;
  return filters;
}

// Each Apply creates a new Query object, which re-runs the fetch. The loaded
// result remembers which Query it answers, so an older result is never shown.
interface Query {
  filters: AuditFilters;
}

interface Loaded {
  forQuery: Query;
  list: AuditList | null;
  summary: AuditSummary | null;
  error: string | null;
}

// A ratio up to 1 is shown as a percentage; a larger number is assumed to be a percentage already.
function percent(rate: number): string {
  const value = rate <= 1 ? rate * 100 : rate;
  return `${value.toFixed(1)}%`;
}

export default function AuditPage() {
  const { token, user } = useAuth();
  const isAdmin = user.api_role === "admin";
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [query, setQuery] = useState<Query>({ filters: toFilters(EMPTY_DRAFT) });
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const liveVersion = useLiveVersion("requests");

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    Promise.all([listAudit(token, query.filters), getAuditSummary(token, query.filters)])
      .then(([list, summary]) => {
        if (!cancelled) setLoaded({ forQuery: query, list, summary, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoaded({
          forQuery: query,
          list: null,
          summary: null,
          error: err instanceof ApiError ? err.message : "Could not load the audit log.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [token, query, isAdmin, liveVersion]);

  if (!isAdmin) {
    return (
      <div className="max-w-2xl space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">The audit log is only available to administrators.</p>
      </div>
    );
  }

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((d) => ({ ...d, [key]: value }) as Draft);
  }

  function apply(event: { preventDefault: () => void }) {
    event.preventDefault();
    setExpanded(null);
    setQuery({ filters: toFilters(draft) });
  }

  function reset() {
    setDraft(EMPTY_DRAFT);
    setExpanded(null);
    setQuery({ filters: toFilters(EMPTY_DRAFT) });
  }

  const current = loaded !== null && loaded.forQuery === query ? loaded : null;
  const records = current?.list?.records ?? [];
  const summary = current?.summary ?? null;

  return (
    <div className="max-w-5xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Every governance decision, newest first by default.</p>
      </header>

      <form onSubmit={apply} className={CARD}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="f-user" className={LABEL}>
              User ID
            </label>
            <input id="f-user" value={draft.user_id} onChange={(e) => update("user_id", e.target.value)} className={INPUT} />
          </div>
          <div className="space-y-1">
            <label htmlFor="f-decision" className={LABEL}>
              Decision
            </label>
            <input
              id="f-decision"
              list="decision-options"
              value={draft.final_decision}
              onChange={(e) => update("final_decision", e.target.value)}
              className={INPUT}
            />
            <datalist id="decision-options">
              <option value="GRANTED" />
              <option value="DENIED" />
            </datalist>
          </div>
          <div className="space-y-1">
            <label htmlFor="f-risk" className={LABEL}>
              Risk level
            </label>
            <input id="f-risk" value={draft.risk_level} onChange={(e) => update("risk_level", e.target.value)} className={INPUT} />
          </div>
          <div className="space-y-1">
            <label htmlFor="f-start" className={LABEL}>
              From date
            </label>
            <input id="f-start" type="date" value={draft.start_date} onChange={(e) => update("start_date", e.target.value)} className={INPUT} />
          </div>
          <div className="space-y-1">
            <label htmlFor="f-end" className={LABEL}>
              To date
            </label>
            <input id="f-end" type="date" value={draft.end_date} onChange={(e) => update("end_date", e.target.value)} className={INPUT} />
          </div>
          <div className="space-y-1">
            <label htmlFor="f-sort" className={LABEL}>
              Sort by
            </label>
            <select
              id="f-sort"
              value={draft.sort_by}
              onChange={(e) => update("sort_by", e.target.value as AuditSortKey)}
              className={INPUT}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={draft.descending} onChange={(e) => update("descending", e.target.checked)} />
          Highest or newest first
        </label>
        <div className="flex gap-3">
          <button type="submit" className={BUTTON_PRIMARY}>
            Apply
          </button>
          <button type="button" onClick={reset} className={BUTTON_SECONDARY}>
            Reset
          </button>
        </div>
      </form>

      {current === null && <p className="text-sm">Loading...</p>}

      {current?.error && (
        <p role="alert" className={ERROR_TEXT}>
          {current.error}
        </p>
      )}

      {summary && (
        <section className="grid gap-4 sm:grid-cols-3" aria-label="Summary">
          <div className={CARD}>
            <p className="text-xs text-zinc-500">Total requests</p>
            <p className="text-2xl font-semibold">{summary.total_requests}</p>
          </div>
          <div className={CARD}>
            <p className="text-xs text-zinc-500">Average risk score</p>
            <p className="text-2xl font-semibold">{Number(summary.average_risk_score.toFixed(2))}</p>
          </div>
          <div className={CARD}>
            <p className="text-xs text-zinc-500">Escalation rate</p>
            <p className="text-2xl font-semibold">{percent(summary.escalation_rate)}</p>
          </div>
          {Object.keys(summary.decision_breakdown).length > 0 && (
            <div className={`${CARD} sm:col-span-3`}>
              <p className="text-xs text-zinc-500">Decisions</p>
              <ul className="flex flex-wrap gap-4 text-sm">
                {Object.entries(summary.decision_breakdown).map(([decision, count]) => (
                  <li key={decision} className="flex items-center gap-2">
                    <Badge value={decision} />
                    <span>{count}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {current?.list && records.length === 0 && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No audit records match. Submit a request first, or clear the filters.
        </p>
      )}

      {records.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th className="px-3 py-2 font-medium">Time</th>
                <th className="px-3 py-2 font-medium">Request</th>
                <th className="px-3 py-2 font-medium">User</th>
                <th className="px-3 py-2 font-medium">Resource</th>
                <th className="px-3 py-2 font-medium">Decision</th>
                <th className="px-3 py-2 font-medium">Risk</th>
                <th className="px-3 py-2 font-medium">
                  <span className="sr-only">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {records.map((record, index) => (
                <Fragment key={index}>
                  <tr className="border-t border-zinc-200 dark:border-zinc-800">
                    <td className="whitespace-nowrap px-3 py-2">{formatTime(record.timestamp)}</td>
                    <td className="px-3 py-2 break-all">{field(record, "request_id")}</td>
                    <td className="px-3 py-2">{field(record, "user_id")}</td>
                    <td className="px-3 py-2">{field(record, "resource_id")}</td>
                    <td className="px-3 py-2">
                      <Badge value={record.final_decision} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <Badge value={record.risk_level} /> <span className="text-zinc-500">{field(record, "risk_score")}</span>
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        aria-expanded={expanded === index}
                        onClick={() => setExpanded(expanded === index ? null : index)}
                        className="text-sm underline"
                      >
                        {expanded === index ? "Hide" : "Details"}
                      </button>
                    </td>
                  </tr>
                  {expanded === index && (
                    <tr className="border-t border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
                      <td colSpan={7} className="px-3 py-4">
                        <div className="space-y-3">
                          {typeof record.request_id === "string" && (
                            <Link
                              href={`/console?request=${encodeURIComponent(record.request_id)}`}
                              className="inline-block text-sm underline"
                            >
                              View path in the console
                            </Link>
                          )}
                          <RecordDetails record={record} />
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}