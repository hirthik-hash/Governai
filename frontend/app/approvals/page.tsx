"use client";

import Link from "next/link";
import { useState } from "react";

import { Badge } from "@/components/Badge";
import { RecordDetails } from "@/components/RecordDetails";
import { ApiError, listAudit, listPending, resolveRequest } from "@/lib/api";
import { toAuditEntries } from "@/lib/audit";
import { useAuth } from "@/lib/auth-context";
import { resourceLabel } from "@/lib/demo-resources";
import { deadlineMs, formatRemaining, toPending } from "@/lib/escalation";
import { formatTime } from "@/lib/format";
import { describeStatus, pipelineFromError } from "@/lib/pipeline";
import type { AuditList, PipelineResponse, ResolveDecision } from "@/lib/types";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";
import { useNow } from "@/lib/useNow";

interface Outcome {
  requestId: string;
  result: PipelineResponse | null;
  error: string | null;
}

// Module-level so its identity is stable across renders (useLoad depends on it).
function loadLedger(token: string): Promise<AuditList> {
  return listAudit(token, { sort_by: "timestamp", descending: true });
}

export default function ApprovalsPage() {
  const { token, user } = useAuth();
  const isAdmin = user.api_role === "admin";
  const pending = useLoad(listPending, token);
  const ledger = useLoad(loadLedger, token, isAdmin);
  const now = useNow();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  async function act(requestId: string, decision: ResolveDecision | null) {
    setBusyId(requestId);
    setOutcome(null);
    try {
      const result = await resolveRequest(token, requestId, decision);
      setOutcome({ requestId, result, error: null });
    } catch (err) {
      const failed = pipelineFromError(err);
      if (failed) setOutcome({ requestId, result: failed, error: null });
      else {
        setOutcome({
          requestId,
          result: null,
          error: err instanceof ApiError ? err.message : "Something went wrong. Please try again.",
        });
      }
    } finally {
      setBusyId(null);
      pending.reload();
      if (isAdmin) ledger.reload();
    }
  }

  const items = (pending.data?.pending ?? []).flatMap((record) => {
    const item = toPending(record);
    return item ? [item] : [];
  });
  const overdue = items.filter((item) => {
    const deadline = deadlineMs(item);
    return deadline !== null && now > 0 && deadline <= now;
  }).length;
  const decided = toAuditEntries(ledger.data?.records ?? [])
    .filter((entry) => entry.approver_user_id !== "")
    .slice(0, 10);

  return (
    <div className="max-w-3xl space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Escalation center</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {isAdmin
              ? "Every request waiting for a human decision, with the time left to decide."
              : "Requests waiting for your decision, with the time left to decide."}
          </p>
        </div>
        <button type="button" onClick={pending.reload} className={BUTTON_SECONDARY}>
          Refresh
        </button>
      </header>

      {outcome && (
        <section aria-live="polite" className={CARD}>
          {outcome.result ? (
            <div className="flex flex-wrap items-center gap-3">
              <Badge value={outcome.result.status} />
              <p className="text-sm">
                {outcome.requestId}: {describeStatus(outcome.result.status)}
              </p>
              {outcome.result.errors && outcome.result.errors.length > 0 && (
                <p role="alert" className={ERROR_TEXT}>
                  {outcome.result.errors.join(" ")}
                </p>
              )}
            </div>
          ) : (
            <p role="alert" className={ERROR_TEXT}>
              {outcome.error}
            </p>
          )}
        </section>
      )}

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">Waiting for a decision</h2>
        {pending.loading && <p className="text-sm">Loading...</p>}
        {pending.error && (
          <p role="alert" className={ERROR_TEXT}>
            {pending.error}
          </p>
        )}
        {pending.data && (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {items.length} waiting{overdue > 0 ? `, ${overdue} timed out` : ""}.
          </p>
        )}
        {pending.data && items.length === 0 && (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">Nothing is waiting for a decision.</p>
        )}

        <ul className="space-y-4">
          {items.map((item, index) => {
            const mine = item.approver_user_id !== "" && item.approver_user_id === user.user_id;
            const deadline = deadlineMs(item);
            const remaining = deadline === null || now === 0 ? null : deadline - now;
            const expired = remaining !== null && remaining <= 0;
            const busy = busyId === item.request_id;

            return (
              <li key={`${item.request_id}-${index}`} className={CARD}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-sm font-medium">
                      {item.requester_name || item.requester_user_id} requests {resourceLabel(item.resource_summary)}
                    </p>
                    <p className="text-xs text-zinc-500">
                      Assigned to {item.approver_name || item.approver_user_id}
                      {mine ? " (you)" : ""} - sent {formatTime(item.sent_at)}
                    </p>
                    <p className="break-all text-xs text-zinc-500">
                      {item.request_id} -{" "}
                      <Link href={`/console?request=${encodeURIComponent(item.request_id)}`} className="underline">
                        View path in the console
                      </Link>
                    </p>
                  </div>
                  {remaining !== null && (
                    <span
                      className={`text-sm ${
                        expired ? "font-medium text-red-600 dark:text-red-400" : "text-zinc-600 dark:text-zinc-400"
                      }`}
                    >
                      {formatRemaining(remaining)}
                    </span>
                  )}
                </div>

                <details>
                  <summary className="cursor-pointer text-sm font-medium">Details</summary>
                  <div className="pt-3">
                    <RecordDetails record={item.record} />
                  </div>
                </details>

                {mine && (
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void act(item.request_id, "approved")}
                      className={BUTTON_PRIMARY}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void act(item.request_id, "rejected")}
                      className={BUTTON_SECONDARY}
                    >
                      Reject
                    </button>
                  </div>
                )}

                {!mine && isAdmin && (
                  <div className="space-y-2">
                    <p className="text-xs text-zinc-500">
                      Only {item.approver_name || item.approver_user_id} can approve or reject this. As an admin you
                      can run the timeout check: it denies the request if its window has passed, and otherwise leaves
                      it waiting.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void act(item.request_id, null)}
                      className={BUTTON_SECONDARY}
                    >
                      Check timeout
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {isAdmin && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Recently decided escalations</h2>
          {ledger.loading && <p className="text-sm">Loading...</p>}
          {ledger.error && (
            <p role="alert" className={ERROR_TEXT}>
              {ledger.error}
            </p>
          )}
          {ledger.data && decided.length === 0 && (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">No escalated request has been decided yet.</p>
          )}
          {decided.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-left text-sm">
                <thead className="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900">
                  <tr>
                    <th className="px-3 py-2 font-medium">Decided</th>
                    <th className="px-3 py-2 font-medium">Request</th>
                    <th className="px-3 py-2 font-medium">Requester</th>
                    <th className="px-3 py-2 font-medium">Resource</th>
                    <th className="px-3 py-2 font-medium">Approver</th>
                    <th className="px-3 py-2 font-medium">Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {decided.map((entry, index) => (
                    <tr key={`${entry.request_id}-${index}`} className="border-t border-zinc-200 dark:border-zinc-800">
                      <td className="whitespace-nowrap px-3 py-2">{formatTime(entry.timestamp)}</td>
                      <td className="break-all px-3 py-2">
                        <Link href={`/console?request=${encodeURIComponent(entry.request_id)}`} className="underline">
                          {entry.request_id}
                        </Link>
                      </td>
                      <td className="px-3 py-2">{entry.user_id}</td>
                      <td className="px-3 py-2">{resourceLabel(entry.resource_id)}</td>
                      <td className="px-3 py-2">{entry.approver_user_id}</td>
                      <td className="px-3 py-2">
                        <Badge value={entry.final_decision} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}