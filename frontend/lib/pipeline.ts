import { ApiError } from "@/lib/api";
import type { PipelineResponse } from "@/lib/types";

/** Failed submissions (400, 409, 503...) still carry a result body; return it when present. */
export function pipelineFromError(err: unknown): PipelineResponse | null {
  if (!(err instanceof ApiError)) return null;
  const body = err.payload;
  if (typeof body === "object" && body !== null && "request_id" in body && "status" in body) {
    return body as PipelineResponse;
  }
  return null;
}

const STATUS_TEXT: Record<string, string> = {
  granted: "Access granted.",
  denied: "Access denied.",
  clarification_needed: "More detail is needed: several resources matched.",
  pending_approval: "Sent to an approver for a human decision.",
  blocked_safe_mode: "The system is in safe mode, so new requests are blocked right now.",
  error: "The request could not be processed.",
};

export function describeStatus(status: string): string {
  return STATUS_TEXT[status] ?? `Status: ${status}`;
}