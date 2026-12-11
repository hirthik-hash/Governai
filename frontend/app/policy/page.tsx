"use client";

import { useState } from "react";

import { Badge } from "@/components/Badge";
import { RecordDetails } from "@/components/RecordDetails";
import { ApiError, askPolicy, explainDecision } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { DecisionExplanation, PolicyAnswer } from "@/lib/types";
import { BUTTON_PRIMARY, CARD, ERROR_TEXT, INPUT, LABEL } from "@/lib/ui";

function emptyAnswerMessage(answer: PolicyAnswer): string {
  if (answer.chunks_considered === 0) {
    return "No policy documents have been uploaded yet, so there is nothing to answer from. An administrator can add some in the Policy library.";
  }
  if ((answer.excerpts ?? []).length > 0) {
    return "The assistant returned no answer for this question. Try rephrasing it.";
  }
  return "Nothing in the policy library matched this question, so there is nothing to answer from. Try different words, or ask an administrator to upload the relevant policy.";
}

export default function PolicyPage() {
  const { token } = useAuth();

  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<PolicyAnswer | null>(null);

  const [requestId, setRequestId] = useState("");
  const [explaining, setExplaining] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<DecisionExplanation | null>(null);

  async function handleAsk(event: { preventDefault: () => void }) {
    event.preventDefault();
    const q = question.trim();
    if (q === "") {
      setAnswer(null);
      setAskError("Type a question first.");
      return;
    }
    setAsking(true);
    setAskError(null);
    setAnswer(null);
    try {
      setAnswer(await askPolicy(token, q));
    } catch (err) {
      setAskError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setAsking(false);
    }
  }

  async function handleExplain(event: { preventDefault: () => void }) {
    event.preventDefault();
    const id = requestId.trim();
    if (id === "") {
      setExplanation(null);
      setExplainError("Enter a request ID.");
      return;
    }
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

  const excerpts = answer?.excerpts ?? [];
  const invalid = answer?.invalid_citations ?? [];
  const cited = answer?.citations_found ?? [];

  return (
    <div className="max-w-3xl space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Policy Q&amp;A</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Advisory only: the assistant explains policy from the uploaded documents. It never decides access; the FSM
          does.
        </p>
      </header>

      <section className="space-y-4">
        <form onSubmit={handleAsk} className={CARD}>
          <div className="space-y-1">
            <label htmlFor="question" className={LABEL}>
              Ask a policy question
            </label>
            <textarea
              id="question"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              rows={3}
              maxLength={1000}
              className={INPUT}
            />
          </div>
          {askError && (
            <p role="alert" className={ERROR_TEXT}>
              {askError}
            </p>
          )}
          <button type="submit" disabled={asking} className={BUTTON_PRIMARY}>
            {asking ? "Thinking..." : "Ask"}
          </button>
          {asking && <p className="text-xs text-zinc-500">The local AI model can take a little while to answer.</p>}
        </form>

        {answer && (
          <section aria-live="polite" className={CARD}>
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{answer.answer || emptyAnswerMessage(answer)}</p>

            <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500">
              <Badge value={answer.grounded ? "grounded" : "not grounded"} />
              {cited.length > 0 && <span>Cites excerpts: {cited.join(", ")}</span>}
              {answer.chunks_considered !== undefined && <span>{answer.chunks_considered} passages considered</span>}
            </div>

            {(answer.grounding_warning || invalid.length > 0) && (
              <p role="alert" className={ERROR_TEXT}>
                Some citations in this answer could not be verified
                {invalid.length > 0 ? ` (excerpts ${invalid.join(", ")})` : ""}. Check the excerpts before relying on
                it.
              </p>
            )}

            {excerpts.length > 0 && (
              <details>
                <summary className="cursor-pointer text-sm font-medium">Policy excerpts used ({excerpts.length})</summary>
                <ol className="space-y-4 pt-3">
                  {excerpts.map((excerpt, index) => (
                    <li key={index}>
                      <p className="mb-1 text-xs font-medium text-zinc-500">Excerpt {index + 1}</p>
                      <RecordDetails record={excerpt} />
                    </li>
                  ))}
                </ol>
              </details>
            )}

            {answer.reasoning && (
              <details>
                <summary className="cursor-pointer text-sm font-medium">How this was produced</summary>
                <p className="whitespace-pre-wrap pt-3 text-sm">{answer.reasoning}</p>
              </details>
            )}
          </section>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">Explain a decision</h2>
        <form onSubmit={handleExplain} className={CARD}>
          <div className="space-y-1">
            <label htmlFor="request-id" className={LABEL}>
              Request ID
            </label>
            <input
              id="request-id"
              value={requestId}
              onChange={(event) => setRequestId(event.target.value)}
              placeholder="e.g. req-1a2b3c4d5e6f"
              autoComplete="off"
              maxLength={100}
              className={INPUT}
            />
            <p className="text-xs text-zinc-500">You can explain your own requests. Admins can explain any request.</p>
          </div>
          {explainError && (
            <p role="alert" className={ERROR_TEXT}>
              {explainError}
            </p>
          )}
          <button type="submit" disabled={explaining} className={BUTTON_PRIMARY}>
            {explaining ? "Explaining..." : "Explain"}
          </button>
        </form>

        {explanation && (
          <section aria-live="polite" className={CARD}>
            <div className="flex flex-wrap items-center gap-3">
              <Badge value={explanation.final_decision} />
              <span className="break-all text-xs text-zinc-500">{explanation.request_id}</span>
            </div>
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{explanation.narrative}</p>
            {!explanation.outcome_consistent && (
              <p role="alert" className={ERROR_TEXT}>
                This explanation does not match the recorded outcome. Treat the recorded decision as the truth.
              </p>
            )}
            {explanation.reasoning && (
              <details>
                <summary className="cursor-pointer text-sm font-medium">How this was produced</summary>
                <p className="whitespace-pre-wrap pt-3 text-sm">{explanation.reasoning}</p>
              </details>
            )}
          </section>
        )}
      </section>
    </div>
  );
}