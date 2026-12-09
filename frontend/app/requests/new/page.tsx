"use client";

import Link from "next/link";
import { useState } from "react";

import { Badge } from "@/components/Badge";
import { RecordDetails } from "@/components/RecordDetails";
import { ApiError, submitRequest } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { DEMO_RESOURCES, resourceLabel } from "@/lib/demo-resources";
import { describeStatus, pipelineFromError } from "@/lib/pipeline";
import type { PipelineResponse, RequestSubmission } from "@/lib/types";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT, INPUT, LABEL } from "@/lib/ui";

export default function NewRequestPage() {
  const { token, user } = useAuth();
  const [resourceName, setResourceName] = useState("");
  const [urgency, setUrgency] = useState("");
  const [location, setLocation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PipelineResponse | null>(null);

  function optionalFields(): RequestSubmission {
    const out: RequestSubmission = {};
    if (urgency.trim() !== "") out.urgency = urgency.trim();
    if (location.trim() !== "") out.location = location.trim();
    return out;
  }

  async function send(submission: RequestSubmission) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await submitRequest(token, submission));
    } catch (err) {
      const failed = pipelineFromError(err);
      if (failed) setResult(failed);
      else setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(event: { preventDefault: () => void }) {
    event.preventDefault();
    const name = resourceName.trim();
    if (name === "") {
      setResult(null);
      setError("Enter the name of the resource you need.");
      return;
    }
    void send({ resource_name: name, ...optionalFields() });
  }

  const candidates = result?.status === "clarification_needed" ? (result.candidate_resource_ids ?? []) : [];

  return (
    <div className="max-w-2xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">New request</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Ask for access to a resource. Requests are always submitted as {user.name} ({user.user_id}).
        </p>
      </header>

      <form onSubmit={handleSubmit} className={CARD}>
        <div className="space-y-1">
          <label htmlFor="resource-name" className={LABEL}>
            Resource
          </label>
          <input
            id="resource-name"
            list="resource-names"
            value={resourceName}
            onChange={(event) => setResourceName(event.target.value)}
            placeholder="e.g. Production Database"
            autoComplete="off"
            maxLength={200}
            className={INPUT}
          />
          <datalist id="resource-names">
            {Object.values(DEMO_RESOURCES).map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <p className="text-xs text-zinc-500">
            Part of a name is enough. If several resources match, you will be asked to pick one.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="urgency" className={LABEL}>
              Urgency (optional)
            </label>
            <input
              id="urgency"
              value={urgency}
              onChange={(event) => setUrgency(event.target.value)}
              maxLength={50}
              className={INPUT}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="location" className={LABEL}>
              Location (optional)
            </label>
            <input
              id="location"
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              maxLength={100}
              className={INPUT}
            />
          </div>
        </div>

        {error && (
          <p role="alert" className={ERROR_TEXT}>
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className={BUTTON_PRIMARY}>
          {busy ? "Submitting..." : "Submit request"}
        </button>
      </form>

      {result && (
        <section aria-live="polite" className={CARD}>
          <div className="flex flex-wrap items-center gap-3">
            <Badge value={result.status} />
            <p className="text-sm">{describeStatus(result.status)}</p>
          </div>

          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-zinc-500">Request ID</dt>
            <dd className="break-all">{result.request_id}</dd>
            <dt className="text-zinc-500">Workflow state</dt>
            <dd>{result.fsm_state || "-"}</dd>
            <dt className="text-zinc-500">Path</dt>
            <dd>
              <Link href={`/console?request=${encodeURIComponent(result.request_id)}`} className="underline">
                View path in the console
              </Link>
            </dd>
          </dl>

          {result.errors && result.errors.length > 0 && (
            <ul role="alert" className={`list-disc space-y-1 pl-5 ${ERROR_TEXT}`}>
              {result.errors.map((message, index) => (
                <li key={index}>{message}</li>
              ))}
            </ul>
          )}

          {candidates.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Which one do you mean?</p>
              <div className="flex flex-wrap gap-2">
                {candidates.map((id) => (
                  <button
                    key={id}
                    type="button"
                    disabled={busy}
                    onClick={() => void send({ resource_id: id, ...optionalFields() })}
                    className={BUTTON_SECONDARY}
                  >
                    {resourceLabel(id)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {result.notification && (
            <details className="space-y-3">
              <summary className="cursor-pointer text-sm font-medium">Approval notification</summary>
              <div className="pt-3">
                <RecordDetails record={result.notification} />
              </div>
            </details>
          )}

          {result.audit_record && (
            <details className="space-y-3">
              <summary className="cursor-pointer text-sm font-medium">Audit record</summary>
              <div className="pt-3">
                <RecordDetails record={result.audit_record} />
              </div>
            </details>
          )}
        </section>
      )}
    </div>
  );
}