"use client";

import { useState } from "react";

import { Badge } from "@/components/Badge";
import { ApiError, evaluateSystemHealth, getSystemHealth } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { EvaluateResult } from "@/lib/types";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

export default function SystemPage() {
  const { token, user } = useAuth();
  const isAdmin = user.api_role === "admin";
  const health = useLoad(getSystemHealth, token, isAdmin);
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [evaluation, setEvaluation] = useState<EvaluateResult | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);

  async function runEvaluation() {
    setConfirming(false);
    setRunning(true);
    setEvalError(null);
    setEvaluation(null);
    try {
      setEvaluation(await evaluateSystemHealth(token));
      health.reload();
    } catch (err) {
      setEvalError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setRunning(false);
    }
  }

  const data = health.data;

  if (!isAdmin) {
    return (
      <div className="max-w-2xl space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">System health</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">System health is only available to administrators.</p>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">System health</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">Current state of the governance system and its checks.</p>
        </div>
        <button type="button" onClick={health.reload} className={BUTTON_SECONDARY}>
          Refresh
        </button>
      </header>

      {health.loading && <p className="text-sm">Loading...</p>}
      {health.error && (
        <p role="alert" className={ERROR_TEXT}>
          {health.error}
        </p>
      )}

      {data && (
        <>
          <section className={CARD}>
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
              <dt className="text-zinc-500">System state</dt>
              <dd>
                <Badge value={data.system_state} />
              </dd>
              <dt className="text-zinc-500">Overall</dt>
              <dd>
                <Badge value={data.overall_healthy ? "healthy" : "unhealthy"} />
              </dd>
              <dt className="text-zinc-500">Safe mode</dt>
              <dd className={data.safe_mode ? "font-medium text-amber-700 dark:text-amber-400" : ""}>
                {data.safe_mode ? "On: new requests are blocked" : "Off"}
              </dd>
            </dl>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold tracking-tight">Checks</h2>
            {data.checks.length === 0 ? (
              <p className="text-sm text-zinc-600 dark:text-zinc-400">No checks have been registered.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-left text-sm">
                  <thead className="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900">
                    <tr>
                      <th className="px-3 py-2 font-medium">Check</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.checks.map((check) => (
                      <tr key={check.name} className="border-t border-zinc-200 dark:border-zinc-800">
                        <td className="px-3 py-2">{check.name}</td>
                        <td className="px-3 py-2">
                          <Badge value={check.healthy ? "healthy" : "unhealthy"} />
                        </td>
                        <td className="px-3 py-2">{check.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={CARD}>
            <h2 className="text-sm font-medium">Run a health evaluation</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              This re-runs every check and can move the system into safe mode if a critical check fails. While safe mode
              is on, new requests are blocked.
            </p>
            {evalError && (
              <p role="alert" className={ERROR_TEXT}>
                {evalError}
              </p>
            )}
            {confirming ? (
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => void runEvaluation()} className={BUTTON_PRIMARY}>
                  Yes, run it
                </button>
                <button type="button" onClick={() => setConfirming(false)} className={BUTTON_SECONDARY}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" disabled={running} onClick={() => setConfirming(true)} className={BUTTON_SECONDARY}>
                {running ? "Running..." : "Run evaluation"}
              </button>
            )}
            {evaluation && (
              <dl aria-live="polite" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-zinc-500">Critical failure found</dt>
                <dd>{evaluation.critical_failure_detected ? "Yes" : "No"}</dd>
                <dt className="text-zinc-500">System state changed</dt>
                <dd>{evaluation.fsm_transitioned ? "Yes" : "No"}</dd>
                <dt className="text-zinc-500">Unhealthy checks</dt>
                <dd>{evaluation.unhealthy_checks.length > 0 ? evaluation.unhealthy_checks.join(", ") : "None"}</dd>
              </dl>
            )}
          </section>
        </>
      )}
    </div>
  );
}