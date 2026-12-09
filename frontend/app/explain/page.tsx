"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { Badge } from "@/components/Badge";
import { Timeline } from "@/components/Timeline";
import { ApiError, explainDecision, listAudit } from "@/lib/api";
import { barClass, FACTOR_INFO, toAuditEntries, triggeredFactors } from "@/lib/audit";
import { useAuth } from "@/lib/auth-context";
import { resourceLabel } from "@/lib/demo-resources";
import { formatTime, humanize } from "@/lib/format";
import { getTimeline } from "@/lib/fsm-api";
import type { AuditList, DecisionExplanation } from "@/lib/types";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT, INPUT, LABEL } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";
import { useLoadWith } from "@/lib/useLoadWith";

// Module-level so its identity is stable across renders (useLoad depends on it).
function loadLedger(token: string): Promise<AuditList> {
  return listAudit(token, { sort_by: "timestamp", descending: true });
}

function ExplainView({ initialId }: { initialId: string }) {
  const { token, user } = useAuth();
  const isAdmin = user.api_role === "admin";

  const [draft, setDraft] = useState(initialId);
  const [selected, setSelected] = useState<string | null>(initialId === "" ? null : initialId);
  const [explaining, setExplaining] = useState(false);
  const [explanation, setExplanation] = useState<DecisionExplanation | null>(null);
  const [explainError, setExplainError] = useState<string | null>(null);

  const ledger = useLoad(loadLedger, token, isAdmin);
  const timeline = useLoadWith(getTimeline, token, selected);

  const entries = toAuditEntries(ledger.data?.records ?? []);
  const recent = entries.slice(0, 8);
  // Newest first, so the first match is the latest record for this request.
  const entry = selected === null ? undefined : entries.find((e) => e.request_id === selected);
  const factors = entry ? triggeredFactors(entry) : [];
  const path = timeline.data;
  const decided = path !== null && (path.final_decision === "GRANTED" || path.final_decision === "DENIED");
  const explanationHere = explanation !== null && explanation.request_id === selected ? explanation : null;

  function choose(id: string) {
    setDraft(id);
    setSelected(id);
    setExplanation(null);
    setExplainError(null);
  }

  function handleSubmit(event: { preventDefault: () => void }) {
    event.preventDefault();
    const id = draft.trim();
    if (id !== "") choose(id);
  }

  async function handleExplain(id: string) {
    setExplaining(true);
    setExplainError(null);
    setExplanation(null);
    try {
      setExplanation(await explainDecision(token, id));
    } catch (err) {
      setExplainError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setExplaining(false);
    }
  }

  return (
    <div className="max-w-4xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Explainability center</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Why a request was decided: the path it took, how each agent reasoned, and a plain-English explanation. The AI
          explains decisions after the fact. It never makes them.
        </p>
      </header>

      <form onSubmit={handleSubmit} className={CARD}>
        <div className="space-y-1">
          <label htmlFor="explain-request" className={LABEL}>
            Request ID
          </label>
          <input
            id="explain-request"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="e.g. req-1a2b3c4d5e6f"
            autoComplete="off"
            maxLength={100}
            className={INPUT}
          />
          <p className="text-xs text-zinc-500">
            {isAdmin
              ? "Pick a recent decision below, or paste any request ID."
              : "You can explain your own requests. Find a request ID on the New request page."}
          </p>
        </div>
        <button type="submit" className={BUTTON_PRIMARY}>
          Explain
        </button>
      </form>

      {isAdmin && (
        <section className={CARD}>
          <h2 className="text-sm font-medium">Recent decisions</h2>
          {ledger.loading && <p className="text-sm">Loading...</p>}
          {ledger.error && (
            <p role="alert" className={ERROR_TEXT}>
              {ledger.error}
            </p>
          )}
          {ledger.data && recent.length === 0 && (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">No decisions yet.</p>
          )}
          {recent.length > 0 && (
            <ul className="space-y-2">
              {recent.map((item, index) => (
                <li key={`${item.request_id}-${index}`}>
                  <button
                    type="button"
                    onClick={() => choose(item.request_id)}
                    className="flex w-full flex-wrap items-center gap-3 rounded border border-zinc-200 px-3 py-2 text-left text-sm hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
                  >
                    <span className="break-all font-medium">{item.request_id}</span>
                    <Badge value={item.final_decision} />
                    <span className="text-xs text-zinc-500">
                      {item.user_id} - {resourceLabel(item.resource_id)} - {formatTime(item.timestamp)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {selected !== null && (
        <>
          <section className={CARD}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h2 className="break-all text-sm font-medium">What happened to {selected}</h2>
              <Link href={`/console?request=${encodeURIComponent(selected)}`} className="text-sm underline">
                Open in the console
              </Link>
            </div>
            {timeline.loading && <p className="text-sm">Loading...</p>}
            {timeline.error && (
              <div className="space-y-2">
                <p role="alert" className={ERROR_TEXT}>
                  {timeline.error}
                </p>
                <p className="text-xs text-zinc-500">
                  The request may not exist, may belong to someone else, or may have stopped before the workflow began.
                </p>
              </div>
            )}
            {path && <Timeline timeline={path} />}
          </section>

          {path && (
            <section className={CARD}>
              <h2 className="text-sm font-medium">Why the agents decided this</h2>
              {entry ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <Badge value={entry.final_decision} />
                    <Badge value={entry.risk_level} />
                    <span>Risk score {entry.risk_score}</span>
                    {entry.approver_user_id !== "" && (
                      <span className="text-zinc-500">Approver {entry.approver_user_id}</span>
                    )}
                  </div>
                  <div
                    role="img"
                    aria-label={`Risk score ${entry.risk_score} out of 100`}
                    className="h-2 rounded bg-zinc-100 dark:bg-zinc-800"
                  >
                    <div
                      className={`h-2 rounded ${barClass(entry.risk_level)}`}
                      style={{ width: `${Math.min(100, Math.max(0, entry.risk_score))}%` }}
                    />
                  </div>
                  {factors.length > 0 && (
                    <ul className="space-y-1 text-sm">
                      {factors.map((name) => (
                        <li key={name}>
                          <span className="font-medium">{humanize(name)}:</span>{" "}
                          <span className="text-zinc-600 dark:text-zinc-400">{FACTOR_INFO[name] ?? "Factor reported by the security agent"}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="space-y-2">
                    <p className="text-xs text-zinc-500">Each agent&apos;s reasoning, in the order it was recorded:</p>
                    <ol className="list-decimal space-y-2 pl-5 text-sm">
                      {entry.trail.map((line, index) => (
                        <li key={index}>{line}</li>
                      ))}
                    </ol>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  {isAdmin
                    ? "There is no audit record for this request yet, so the agents reasoning is not available. It appears once the request has been decided."
                    : "The agents reasoning trail is visible to administrators. The plain-English explanation below is available for your own decided requests."}
                </p>
              )}
            </section>
          )}

          {path && (
            <section className={CARD}>
              <h2 className="text-sm font-medium">Plain-English explanation</h2>
              {decided ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    disabled={explaining}
                    onClick={() => void handleExplain(path.request_id)}
                    className={BUTTON_SECONDARY}
                  >
                    {explaining ? "Explaining..." : "Explain this decision (uses the AI model)"}
                  </button>
                  {explaining && <p className="text-xs text-zinc-500">The local AI model can take a little while to answer.</p>}
                  {explainError && (
                    <p role="alert" className={ERROR_TEXT}>
                      {explainError}
                    </p>
                  )}
                  {explanationHere && (
                    <div aria-live="polite" className="space-y-3 rounded border border-zinc-200 p-4 dark:border-zinc-800">
                      <Badge value={explanationHere.final_decision} />
                      <p className="whitespace-pre-wrap text-sm leading-relaxed">{explanationHere.narrative}</p>
                      {!explanationHere.outcome_consistent && (
                        <p role="alert" className={ERROR_TEXT}>
                          This explanation does not match the recorded outcome. Treat the recorded decision as the truth.
                        </p>
                      )}
                      {explanationHere.reasoning && (
                        <details>
                          <summary className="cursor-pointer text-sm font-medium">How this was produced</summary>
                          <p className="whitespace-pre-wrap pt-3 text-sm">{explanationHere.reasoning}</p>
                        </details>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  An explanation is available once the request has been decided. This one has not been.
                </p>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

// useSearchParams needs a Suspense boundary. Keying the view by the id in the
// address makes a link to /explain?request=... reset the page to that request.
function ExplainLoader() {
  const params = useSearchParams();
  const requestId = (params.get("request") ?? "").trim();
  return <ExplainView key={requestId} initialId={requestId} />;
}

export default function ExplainPage() {
  return (
    <Suspense fallback={<p className="text-sm">Loading...</p>}>
      <ExplainLoader />
    </Suspense>
  );
}