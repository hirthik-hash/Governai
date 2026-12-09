"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { Badge } from "@/components/Badge";
import { listAudit } from "@/lib/api";
import { barClass, FACTOR_INFO, toAuditEntries, triggeredFactors, type AuditEntry } from "@/lib/audit";
import { useAuth } from "@/lib/auth-context";
import { resourceLabel } from "@/lib/demo-resources";
import { formatTime, humanize } from "@/lib/format";
import type { AuditList } from "@/lib/types";
import { CARD, ERROR_TEXT } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

const LEVEL_ORDER = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const TABLE_LIMIT = 10;

// Module-level so its identity is stable across renders (useLoad depends on it).
function loadLedger(token: string): Promise<AuditList> {
  return listAudit(token, { sort_by: "timestamp", descending: true });
}

function BarRow({ label, count, max, color }: { label: ReactNode; count: number; max: number; color: string }) {
  return (
    <li className="grid grid-cols-[9rem_1fr_2rem] items-center gap-3 text-sm">
      <span>{label}</span>
      <span className="h-2 rounded bg-zinc-100 dark:bg-zinc-800">
        <span className={`block h-2 rounded ${color}`} style={{ width: `${max === 0 ? 0 : (count / max) * 100}%` }} />
      </span>
      <span className="text-right tabular-nums">{count}</span>
    </li>
  );
}

function RequestTable({ rows }: { rows: AuditEntry[] }) {
  const shown = rows.slice(0, TABLE_LIMIT);
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900">
            <tr>
              <th className="px-3 py-2 font-medium">Time</th>
              <th className="px-3 py-2 font-medium">Request</th>
              <th className="px-3 py-2 font-medium">User</th>
              <th className="px-3 py-2 font-medium">Resource</th>
              <th className="px-3 py-2 font-medium">Risk</th>
              <th className="px-3 py-2 font-medium">Decision</th>
              <th className="px-3 py-2 font-medium">
                <span className="sr-only">Why</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((entry, index) => (
              <tr key={`${entry.request_id}-${index}`} className="border-t border-zinc-200 dark:border-zinc-800">
                <td className="whitespace-nowrap px-3 py-2">{formatTime(entry.timestamp)}</td>
                <td className="break-all px-3 py-2">{entry.request_id}</td>
                <td className="px-3 py-2">{entry.user_id}</td>
                <td className="px-3 py-2">{resourceLabel(entry.resource_id)}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  <Badge value={entry.risk_level} /> <span className="text-zinc-500">{entry.risk_score}</span>
                </td>
                <td className="px-3 py-2">
                  <Badge value={entry.final_decision} />
                </td>
                <td className="px-3 py-2">
                  <Link href={`/explain?request=${encodeURIComponent(entry.request_id)}`} className="underline">
                    Why
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > TABLE_LIMIT && (
        <p className="text-xs text-zinc-500">
          Showing the {TABLE_LIMIT} newest of {rows.length}.
        </p>
      )}
    </div>
  );
}

export default function SecurityPage() {
  const { token, user } = useAuth();
  const isAdmin = user.api_role === "admin";
  const ledger = useLoad(loadLedger, token, isAdmin);

  if (!isAdmin) {
    return (
      <div className="max-w-2xl space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Security &amp; anomalies</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">This page is only available to administrators.</p>
      </div>
    );
  }

  const entries = toAuditEntries(ledger.data?.records ?? []);
  const total = entries.length;

  const byLevel = new Map<string, number>();
  for (const entry of entries) {
    const level = entry.risk_level || "UNKNOWN";
    byLevel.set(level, (byLevel.get(level) ?? 0) + 1);
  }
  const levels = [...LEVEL_ORDER, ...[...byLevel.keys()].filter((level) => !LEVEL_ORDER.includes(level))];
  const levelMax = Math.max(0, ...levels.map((level) => byLevel.get(level) ?? 0));

  const byFactor = new Map<string, number>();
  for (const entry of entries) {
    for (const factor of triggeredFactors(entry)) byFactor.set(factor, (byFactor.get(factor) ?? 0) + 1);
  }
  const factorRows = [...byFactor.entries()].sort((a, b) => b[1] - a[1]);
  const factorMax = Math.max(0, ...factorRows.map(([, count]) => count));

  const elevated = entries.filter((entry) => entry.risk_level === "HIGH" || entry.risk_level === "CRITICAL");
  const denied = entries.filter((entry) => entry.final_decision === "DENIED");
  const escalated = entries.filter((entry) => entry.approver_user_id !== "").length;
  const averageRisk = total === 0 ? 0 : entries.reduce((sum, entry) => sum + entry.risk_score, 0) / total;
  const blacklistUsers = [
    ...new Set(entries.filter((entry) => entry.trail.some((line) => /blacklist/i.test(line))).map((entry) => entry.user_id)),
  ];

  const perUser = new Map<string, { requests: number; denied: number; maxScore: number; maxLevel: string }>();
  for (const entry of entries) {
    const row = perUser.get(entry.user_id) ?? { requests: 0, denied: 0, maxScore: -1, maxLevel: "" };
    row.requests += 1;
    if (entry.final_decision === "DENIED") row.denied += 1;
    if (entry.risk_score > row.maxScore) {
      row.maxScore = entry.risk_score;
      row.maxLevel = entry.risk_level;
    }
    perUser.set(entry.user_id, row);
  }
  const users = [...perUser.entries()]
    .sort((a, b) => b[1].denied - a[1].denied || b[1].maxScore - a[1].maxScore)
    .slice(0, 8);

  return (
    <div className="max-w-5xl space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Security &amp; anomalies</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Risk patterns across every decision in the audit ledger. Read-only.
        </p>
      </header>

      {ledger.loading && <p className="text-sm">Loading...</p>}
      {ledger.error && (
        <p role="alert" className={ERROR_TEXT}>
          {ledger.error}
        </p>
      )}
      {ledger.data && total === 0 && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          The audit ledger is empty. Submit some requests first, then come back.
        </p>
      )}

      {total > 0 && (
        <>
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Summary">
            <div className={CARD}>
              <p className="text-xs text-zinc-500">Decisions recorded</p>
              <p className="text-2xl font-semibold">{total}</p>
            </div>
            <div className={CARD}>
              <p className="text-xs text-zinc-500">Elevated risk (high or critical)</p>
              <p className="text-2xl font-semibold">{elevated.length}</p>
            </div>
            <div className={CARD}>
              <p className="text-xs text-zinc-500">Denied</p>
              <p className="text-2xl font-semibold">{denied.length}</p>
            </div>
            <div className={CARD}>
              <p className="text-xs text-zinc-500">Average risk score</p>
              <p className="text-2xl font-semibold">{Number(averageRisk.toFixed(1))}</p>
              <p className="text-xs text-zinc-500">{escalated} sent to an approver</p>
            </div>
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <div className={CARD}>
              <h2 className="text-sm font-medium">Risk levels</h2>
              <ul className="space-y-2">
                {levels.map((level) => (
                  <BarRow
                    key={level}
                    label={<Badge value={level} />}
                    count={byLevel.get(level) ?? 0}
                    max={levelMax}
                    color={barClass(level)}
                  />
                ))}
              </ul>
            </div>

            <div className={CARD}>
              <h2 className="text-sm font-medium">What triggered the risk</h2>
              {factorRows.length === 0 ? (
                <p className="text-sm text-zinc-600 dark:text-zinc-400">No risk factors have fired in any recorded decision.</p>
              ) : (
                <ul className="space-y-2">
                  {factorRows.map(([name, count]) => (
                    <BarRow key={name} label={humanize(name)} count={count} max={factorMax} color="bg-zinc-500" />
                  ))}
                </ul>
              )}
              {factorRows.length > 0 && (
                <details className="text-xs text-zinc-600 dark:text-zinc-400">
                  <summary className="cursor-pointer">What these mean</summary>
                  <ul className="space-y-1 pt-2">
                    {factorRows.map(([name]) => (
                      <li key={name}>
                        <span className="font-medium">{humanize(name)}:</span> {FACTOR_INFO[name] ?? "Factor reported by the security agent"}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </section>

          {blacklistUsers.length > 0 && (
            <section className={CARD}>
              <h2 className="text-sm font-medium">Blacklist hits</h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                The reasoning trail mentions the blacklist for: {blacklistUsers.join(", ")}.
              </p>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-lg font-semibold tracking-tight">Elevated-risk requests</h2>
            {elevated.length === 0 ? (
              <p className="text-sm text-zinc-600 dark:text-zinc-400">No request has reached high or critical risk.</p>
            ) : (
              <RequestTable rows={elevated} />
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold tracking-tight">Denied requests</h2>
            {denied.length === 0 ? (
              <p className="text-sm text-zinc-600 dark:text-zinc-400">Nothing has been denied.</p>
            ) : (
              <RequestTable rows={denied} />
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold tracking-tight">Users to watch</h2>
            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-left text-sm">
                <thead className="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900">
                  <tr>
                    <th className="px-3 py-2 font-medium">User</th>
                    <th className="px-3 py-2 font-medium">Requests</th>
                    <th className="px-3 py-2 font-medium">Denied</th>
                    <th className="px-3 py-2 font-medium">Highest risk</th>
                    <th className="px-3 py-2 font-medium">
                      <span className="sr-only">Flag</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {users.map(([userId, row]) => (
                    <tr key={userId} className="border-t border-zinc-200 dark:border-zinc-800">
                      <td className="px-3 py-2">{userId}</td>
                      <td className="px-3 py-2">{row.requests}</td>
                      <td className="px-3 py-2">{row.denied}</td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <Badge value={row.maxLevel} /> <span className="text-zinc-500">{row.maxScore}</span>
                      </td>
                      <td className="px-3 py-2">{row.denied >= 2 && <Badge value="repeated denials" />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}