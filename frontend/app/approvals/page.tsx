"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { Badge } from "@/components/Badge";
import { RecordDetails } from "@/components/RecordDetails";
import { ApiError, listPending, resolveRequest } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { describeStatus, pipelineFromError } from "@/lib/pipeline";
import type { PendingEscalations, PipelineResponse, ResolveDecision } from "@/lib/types";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT } from "@/lib/ui";

// The list is stored with the reload counter it was fetched for, so a result
// from an older fetch is never shown as the current one.
interface Loaded {
  key: number;
  data: PendingEscalations | null;
  error: string | null;
}

interface Outcome {
  requestId: string;
  result: PipelineResponse | null;
  error: string | null;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export default function ApprovalsPage() {
  const { token, user } = useAuth();
  const isAdmin = user.api_role === "admin";
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listPending(token)
      .then((data) => {
        if (!cancelled) setLoaded({ key: reload, data, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoaded({
          key: reload,
          data: null,
          error: err instanceof ApiError ? err.message : "Could not load approvals.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [token, reload]);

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
      setReload((n) => n + 1);
    }
  }

  const current = loaded !== null && loaded.key === reload ? loaded : null;
  const pending = current?.data?.pending ?? [];

  return (
    <div className="max-w-3xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Approvals</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {isAdmin
              ? "All requests waiting for a human decision."
              : "Requests waiting for your decision."}
          </p>
        </div>
        <button type="button" onClick={() => setReload((n) => n + 1)} className={BUTTON_SECONDARY}>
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

      {current === null && <p className="text-sm">Loading...</p>}

      {current?.error && (
        <p role="alert" className={ERROR_TEXT}>
          {current.error}
        </p>
      )}

      {current?.data && pending.length === 0 && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Nothing is waiting for a decision.</p>
      )}

      <ul className="space-y-4">
        {pending.map((record, index) => {
          const requestId = asText(record.request_id);
          const approverId = asText(record.approver_user_id);
          const mine = approverId !== "" && approverId === user.user_id;
          const busy = busyId !== null && busyId === requestId;

          return (
            <li key={`${requestId}-${index}`} className={CARD}>
              <div className="space-y-1">
                <p className="break-all text-sm font-medium">{requestId || "Request without an id"}</p>
                {requestId !== "" && (
                  <Link href={`/console?request=${encodeURIComponent(requestId)}`} className="inline-block text-xs underline">
                    View path in the console
                  </Link>
                )}
                <p className="text-xs text-zinc-500">
                  Assigned to {approverId || "unknown"}
                  {mine ? " (you)" : ""}
                </p>
              </div>

              <details>
                <summary className="cursor-pointer text-sm font-medium">Details</summary>
                <div className="pt-3">
                  <RecordDetails record={record} />
                </div>
              </details>

              {requestId !== "" && mine && (
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act(requestId, "approved")}
                    className={BUTTON_PRIMARY}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act(requestId, "rejected")}
                    className={BUTTON_SECONDARY}
                  >
                    Reject
                  </button>
                </div>
              )}

              {requestId !== "" && !mine && isAdmin && (
                <div className="space-y-2">
                  <p className="text-xs text-zinc-500">
                    Only {approverId || "the assigned approver"} can approve or reject this. As an admin you can
                    run the timeout check.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act(requestId, null)}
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
    </div>
  );
}