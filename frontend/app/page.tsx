"use client";

import Link from "next/link";

import { Badge } from "@/components/Badge";
import { getAuditSummary, getSystemHealth, listPending } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { percent } from "@/lib/format";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

export default function OverviewPage() {
  const { token, user } = useAuth();
  const isAdmin = user.api_role === "admin";
  const pending = useLoad(listPending, token);
  const health = useLoad(getSystemHealth, token, isAdmin);
  const audit = useLoad(getAuditSummary, token, isAdmin);

  return (
    <div className="max-w-4xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Signed in as {user.name}.</p>
      </header>

      <div className="flex flex-wrap gap-3">
        <Link href="/requests/new" className={`${BUTTON_PRIMARY} inline-block`}>
          New request
        </Link>
        <Link href="/policy" className={`${BUTTON_SECONDARY} inline-block`}>
          Ask a policy question
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <section className={CARD}>
          <h2 className="text-sm font-medium">{isAdmin ? "Waiting for a decision (all)" : "Waiting for your decision"}</h2>
          {pending.loading && <p className="text-sm">Loading...</p>}
          {pending.error && (
            <p role="alert" className={ERROR_TEXT}>
              {pending.error}
            </p>
          )}
          {pending.data && <p className="text-3xl font-semibold">{pending.data.count}</p>}
          <Link href="/approvals" className="inline-block text-sm underline">
            Open approvals
          </Link>
        </section>

        <section className={CARD}>
          <h2 className="text-sm font-medium">System</h2>
          {health.loading && <p className="text-sm">Loading...</p>}
          {!isAdmin && <p className="text-sm text-zinc-600 dark:text-zinc-400">System health is visible to administrators.</p>}
          {health.error && <p className="text-sm text-zinc-600 dark:text-zinc-400">{health.error}</p>}
          {health.data && (
            <div className="space-y-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge value={health.data.system_state} />
                <Badge value={health.data.overall_healthy ? "healthy" : "unhealthy"} />
              </div>
              {health.data.safe_mode && (
                <p className="font-medium text-amber-700 dark:text-amber-400">Safe mode is on: new requests are blocked.</p>
              )}
            </div>
          )}
          {isAdmin && (
            <Link href="/system" className="inline-block text-sm underline">
              System health
            </Link>
          )}
        </section>

        {isAdmin && (
          <section className={`${CARD} sm:col-span-2`}>
            <h2 className="text-sm font-medium">Audit summary</h2>
            {audit.loading && <p className="text-sm">Loading...</p>}
            {audit.error && (
              <p role="alert" className={ERROR_TEXT}>
                {audit.error}
              </p>
            )}
            {audit.data && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-zinc-500">Total requests</dt>
                <dd>{audit.data.total_requests}</dd>
                <dt className="text-zinc-500">Escalation rate</dt>
                <dd>{percent(audit.data.escalation_rate)}</dd>
              </dl>
            )}
            <Link href="/audit" className="inline-block text-sm underline">
              Open audit log
            </Link>
          </section>
        )}
      </div>

      <section className={CARD}>
        <h2 className="text-sm font-medium">Your profile</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-zinc-500">User ID</dt>
          <dd>{user.user_id}</dd>
          <dt className="text-zinc-500">Name</dt>
          <dd>{user.name}</dd>
          <dt className="text-zinc-500">Department</dt>
          <dd>{user.department}</dd>
          <dt className="text-zinc-500">Job title</dt>
          <dd>{user.role}</dd>
          <dt className="text-zinc-500">Clearance</dt>
          <dd>{user.clearance_level}</dd>
          <dt className="text-zinc-500">API role</dt>
          <dd>{user.api_role}</dd>
        </dl>
      </section>
    </div>
  );
}