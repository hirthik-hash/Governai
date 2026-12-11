"use client";

import Link from "next/link";

import { AgentStatusBadge } from "@/components/AgentStatusBadge";
import { getAgents, kindLabel, statusInfo } from "@/lib/agents";
import { useAuth } from "@/lib/auth-context";
import { humanize } from "@/lib/format";
import { BUTTON_SECONDARY, CARD, ERROR_TEXT } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

type FlowStep = { key: string; note?: string } | { fsm: true };

// The order a request travels. The FSM decides between the agents that feed it
// and the one that records the outcome.
const FLOW: FlowStep[] = [
  { key: "request_understanding" },
  { key: "access_validation" },
  { key: "security_risk" },
  { fsm: true },
  { key: "escalation", note: "only when approval is needed" },
  { key: "audit_compliance" },
];

export default function AgentsPage() {
  const { token, user } = useAuth();
  const isAdmin = user.api_role === "admin";
  const agents = useLoad(getAgents, token, isAdmin);

  if (!isAdmin) {
    return (
      <div className="max-w-2xl space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Agent monitoring</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">This page is only available to administrators.</p>
      </div>
    );
  }

  const data = agents.data;
  const list = data?.agents ?? [];
  const byKey = new Map(list.map((agent) => [agent.key, agent] as const));
  const healthy = list.filter((agent) => agent.status === "ok").length;
  const attention = list.filter((agent) => agent.status === "degraded" || agent.status === "unavailable").length;

  return (
    <div className="max-w-5xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Agent monitoring</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            The seven agents, what each one may influence, and how each is doing right now. Read-only.
          </p>
        </div>
        <button type="button" onClick={agents.reload} className={BUTTON_SECONDARY}>
          Refresh
        </button>
      </header>

      {agents.loading && (
        <p className="text-sm">
          Loading... <span className="text-zinc-500">Checking the AI server can take a moment when it is down.</span>
        </p>
      )}
      {agents.error && (
        <p role="alert" className={ERROR_TEXT}>
          {agents.error}
        </p>
      )}

      {data && (
        <>
          {data.safe_mode && (
            <p
              role="status"
              className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
            >
              Safe mode is on: requests that would be granted are blocked until the system recovers.{" "}
              <Link href="/system" className="underline">
                See System health
              </Link>
              .
            </p>
          )}

          <section className="grid gap-4 sm:grid-cols-3" aria-label="Summary">
            <div className={CARD}>
              <p className="text-xs text-zinc-500">Agents healthy</p>
              <p className="text-2xl font-semibold">
                {healthy} <span className="text-base font-normal text-zinc-500">of {list.length}</span>
              </p>
            </div>
            <div className={CARD}>
              <p className="text-xs text-zinc-500">Need attention</p>
              <p className="text-2xl font-semibold">{attention}</p>
            </div>
            <div className={CARD}>
              <p className="text-xs text-zinc-500">System state</p>
              <p className="text-lg font-semibold">{humanize(data.system_state)}</p>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold tracking-tight">How a request travels</h2>
            <ol aria-label="Decision pipeline" className="flex flex-wrap items-center gap-2 text-sm">
              {FLOW.map((step, index) => {
                const agent = "fsm" in step ? null : byKey.get(step.key);
                if (!("fsm" in step) && !agent) return null;
                return (
                  <li key={index} className="flex items-center gap-2">
                    {index > 0 && (
                      <span aria-hidden="true" className="text-zinc-400">
                        &rarr;
                      </span>
                    )}
                    {"fsm" in step ? (
                      <span className="rounded border-2 border-zinc-900 px-2 py-1 font-medium dark:border-zinc-100">
                        FSM decides
                      </span>
                    ) : (
                      agent && (
                        <span className="flex items-center gap-1.5 rounded border border-zinc-200 px-2 py-1 dark:border-zinc-800">
                          <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${statusInfo(agent.status).dot}`} />
                          <span className="sr-only">{statusInfo(agent.status).label}: </span>
                          {agent.number}. {agent.name}
                          {step.note && <span className="text-xs text-zinc-500"> ({step.note})</span>}
                        </span>
                      )
                    )}
                  </li>
                );
              })}
            </ol>
            <p className="text-xs text-zinc-500">
              Failure Recovery watches system health and can switch on safe mode. Policy Intelligence only advises
              people: it never takes part in a decision.
            </p>
          </section>

          <ul className="grid gap-4 lg:grid-cols-2">
            {list.map((agent) => (
              <li key={agent.key} className={CARD}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-zinc-500">Agent {agent.number}</p>
                    <h3 className="text-base font-semibold">{agent.name}</h3>
                  </div>
                  <AgentStatusBadge status={agent.status} />
                </div>
                <p className="text-sm">{agent.purpose}</p>
                <p className="flex flex-wrap gap-2 text-xs">
                  <span className="rounded border border-zinc-200 px-2 py-0.5 dark:border-zinc-800">
                    {kindLabel(agent.kind)}
                  </span>
                  <span className="rounded border border-zinc-200 px-2 py-0.5 dark:border-zinc-800">
                    {agent.influence}
                  </span>
                </p>
                <p className="text-sm text-zinc-600 dark:text-zinc-400">{agent.detail}</p>
                {agent.facts.length > 0 && (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                    {agent.facts.map((fact) => (
                      <div key={fact.label} className="contents">
                        <dt className="text-zinc-500">{fact.label}</dt>
                        <dd className="break-words">{fact.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}