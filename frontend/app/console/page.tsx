"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { Badge } from "@/components/Badge";
import { FsmDiagram } from "@/components/FsmDiagram";
import { RecordDetails } from "@/components/RecordDetails";
import { Timeline } from "@/components/Timeline";
import { ApiError, explainDecision, listAudit } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatTime } from "@/lib/format";
import { getFsmDefinition, getTimeline } from "@/lib/fsm-api";
import type { AuditList, DecisionExplanation } from "@/lib/types";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT, INPUT, LABEL } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";
import { useLoadWith } from "@/lib/useLoadWith";

// Module-level so its identity is stable across renders (useLoad depends on it).
function loadDecisions(token: string): Promise<AuditList> {
  return listAudit(token, { sort_by: "timestamp", descending: true });
}

function ConsoleView({ initialId }: { initialId: string }) {
  const { token, user } = useAuth();
  const isAdmin = user.api_role === "admin";

  const [draft, setDraft] = useState(initialId);
  const [selected, setSelected] = useState<string | null>(initialId === "" ? null : initialId);
  const [explaining, setExplaining] = useState(false);
  const [explanation, setExplanation] = useState<DecisionExplanation | null>(null);
  const [explainError, setExplainError] = useState<string | null>(null);

  const definitions = useLoad(getFsmDefinition, token);
  const decisions = useLoad(loadDecisions, token, isAdmin);
  const timeline = useLoadWith(getTimeline, token, selected);

  const records = decisions.data?.records ?? [];
  const recent = records.slice(0, 8);
  // Newest first, so the first match is the latest record for this request.
  const auditRecord = selected === null ? undefined : records.find((r) => r.request_id === selected);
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
        <h1 className="text-2xl font-semibold tracking-tight">Governance console</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Follow one request through the governance FSM, step by step. Read-only: nothing here can change a decision.
        </p>
      </header>

      <form onSubmit={handleSubmit} className={CARD}>
        <div className="space-y-1">
          <label htmlFor="console-request" className={LABEL}>
            Request ID
          </label>
          <input
            id="console-request"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="e.g. req-1a2b3c4d5e6f"
            autoComplete="off"
            maxLength={100}
            className={INPUT}
          />
          <p className="text-xs text-zinc-500">
            Find a request ID on the New request or Approvals page
            {isAdmin ? ", or pick a recent decision below. As an admin you can open anyone's request." : ". You can open your own requests."}
          </p>
        </div>
        <button type="submit" className={BUTTON_PRIMARY}>
          Show path
        </button>
      </form>

      {isAdmin && (
        <section className={CARD}>
          <h2 className="text-sm font-medium">Recent decisions</h2>
          {decisions.loading && <p className="text-sm">Loading...</p>}
          {decisions.error && (
            <p role="alert" className={ERROR_TEXT}>
              {decisions.error}
            </p>
          )}
          {decisions.data && recent.length === 0 && (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">No decisions yet.</p>
          )}
          {recent.length > 0 && (
            <ul className="space-y-2">
              {recent.map((record, index) => {
                const id = typeof record.request_id === "string" ? record.request_id : "";
                if (id === "") return null;
                return (
                  <li key={`${id}-${index}`}>
                    <button
                      type="button"
                      onClick={() => choose(id)}
                      className="flex w-full flex-wrap items-center gap-3 rounded border border-zinc-200 px-3 py-2 text-left text-sm hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
                    >
                      <span className="break-all font-medium">{id}</span>
                      <Badge value={record.final_decision} />
                      <span className="text-xs text-zinc-500">{formatTime(record.timestamp)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {selected !== null && (
        <section className={CARD}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h2 className="break-all text-sm font-medium">Path of {selected}</h2>
            <button type="button" onClick={timeline.reload} className={BUTTON_SECONDARY}>
              Refresh
            </button>
          </div>

          {timeline.loading && <p className="text-sm">Loading...</p>}
          {timeline.error && (
            <div className="space-y-2">
              <p role="alert" className={ERROR_TEXT}>
                {timeline.error}
              </p>
              <p className="text-xs text-zinc-500">
                The request may not exist, may belong to someone else, or may have stopped before the workflow began
                (for example when it only asked for clarification).
              </p>
            </div>
          )}

          {path && (
            <>
              <Timeline timeline={path} />

              {auditRecord && (
                <details>
                  <summary className="cursor-pointer text-sm font-medium">Audit record</summary>
                  <div className="pt-3">
                    <RecordDetails record={auditRecord} />
                  </div>
                </details>
              )}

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
                  {explainError && (
                    <p role="alert" className={ERROR_TEXT}>
                      {explainError}
                    </p>
                  )}
                  {explanationHere && (
                    <div aria-live="polite" className="space-y-2 rounded border border-zinc-200 p-4 dark:border-zinc-800">
                      <Badge value={explanationHere.final_decision} />
                      <p className="whitespace-pre-wrap text-sm leading-relaxed">{explanationHere.narrative}</p>
                      {!explanationHere.outcome_consistent && (
                        <p role="alert" className={ERROR_TEXT}>
                          This explanation does not match the recorded outcome. Treat the recorded decision as the truth.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-zinc-500">An explanation is available once the request has been decided.</p>
              )}
            </>
          )}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Governance FSM</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Drawn from the backend rulebook, so it always matches the real rules.
          {path ? " The highlighted path is this request's journey." : " Pick a request to highlight its path."}
        </p>
        {definitions.loading && <p className="text-sm">Loading...</p>}
        {definitions.error && (
          <p role="alert" className={ERROR_TEXT}>
            {definitions.error}
          </p>
        )}
        {definitions.data && (
          <>
            <FsmDiagram
              definition={definitions.data.governance}
              steps={path?.steps}
              currentState={path?.current_state ?? null}
            />
            <details>
              <summary className="cursor-pointer text-sm font-medium">System health FSM</summary>
              <div className="pt-3">
                <FsmDiagram definition={definitions.data.recovery} />
              </div>
            </details>
          </>
        )}
      </section>
    </div>
  );
}

// useSearchParams needs a Suspense boundary. Keying the view by the id in the
// address makes a link to /console?request=... reset the page to that request.
function ConsoleLoader() {
  const params = useSearchParams();
  const requestId = (params.get("request") ?? "").trim();
  return <ConsoleView key={requestId} initialId={requestId} />;
}

export default function ConsolePage() {
  return (
    <Suspense fallback={<p className="text-sm">Loading...</p>}>
      <ConsoleLoader />
    </Suspense>
  );
}