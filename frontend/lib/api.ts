import { API_BASE_URL } from "@/lib/config";
import { clearToken } from "@/lib/session";
import type {
  AuditFilters,
  AuditList,
  AuditSummary,
  CurrentUser,
  DecisionExplanation,
  EvaluateResult,
  HealthResponse,
  PendingEscalations,
  PipelineResponse,
  PolicyAnswer,
  PolicyConflicts,
  PolicyDocument,
  PolicyDocumentList,
  RequestSubmission,
  ResolveDecision,
  SystemHealth,
  TokenResponse,
} from "@/lib/types";

/** A failed API call. status 0 means the server could not be reached at all. */
export class ApiError extends Error {
  readonly status: number;
  /** The parsed JSON body of a failed response, when there was one. */
  readonly payload: unknown;

  constructor(status: number, message: string, payload: unknown = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

type QueryValue = string | number | boolean | null | undefined;

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  token?: string | null;
  body?: unknown;
  query?: Record<string, QueryValue>;
}

// FastAPI reports errors as {"detail": "..."}. A 422 validation error has a
// list there instead; show its first problem as "field: message".
function messageFrom(payload: unknown, fallback: string): string {
  if (typeof payload === "object" && payload !== null && "detail" in payload) {
    const detail = (payload as { detail: unknown }).detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as { msg?: unknown; loc?: unknown } | null;
      if (first && typeof first.msg === "string") {
        const where = Array.isArray(first.loc) ? first.loc.filter((part) => part !== "body").join(".") : "";
        return where ? `${where}: ${first.msg}` : first.msg;
      }
    }
  }
  return fallback;
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const url = `${API_BASE_URL}${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined && value !== "") params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `${url}?${text}` : url;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", token, body, query } = options;

  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  let payloadBody: BodyInit | undefined;
  if (body instanceof FormData) {
    // The browser sets the multipart boundary itself; do not set Content-Type.
    payloadBody = body;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payloadBody = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path, query), { method, headers, body: payloadBody });
  } catch {
    throw new ApiError(0, "Cannot reach the GovernAI server");
  }

  if (response.status === 204) return undefined as T;

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    // Not JSON: leave payload null and fall back to the status line below.
  }

  if (!response.ok) {
    // A rejected token (expired or revoked) signs the person out everywhere.
    if (response.status === 401 && token) clearToken();
    throw new ApiError(response.status, messageFrom(payload, `Request failed (${response.status})`), payload);
  }
  return payload as T;
}

// ---- Public ----

export function getHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/healthz");
}

export function login(userId: string, password: string): Promise<TokenResponse> {
  return apiRequest<TokenResponse>("/auth/login", {
    method: "POST",
    body: { user_id: userId, password },
  });
}

// ---- Signed in ----

export function getCurrentUser(token: string): Promise<CurrentUser> {
  return apiRequest<CurrentUser>("/auth/me", { token });
}

export function getSystemHealth(token: string): Promise<SystemHealth> {
  return apiRequest<SystemHealth>("/system/health", { token });
}

export function evaluateSystemHealth(token: string): Promise<EvaluateResult> {
  return apiRequest<EvaluateResult>("/system/health/evaluate", { method: "POST", token });
}

export function submitRequest(token: string, submission: RequestSubmission): Promise<PipelineResponse> {
  return apiRequest<PipelineResponse>("/requests", { method: "POST", token, body: submission });
}

export function listPending(token: string): Promise<PendingEscalations> {
  return apiRequest<PendingEscalations>("/requests/pending", { token });
}

export function resolveRequest(
  token: string,
  requestId: string,
  decision: ResolveDecision | null,
): Promise<PipelineResponse> {
  return apiRequest<PipelineResponse>(`/requests/${encodeURIComponent(requestId)}/resolve`, {
    method: "POST",
    token,
    body: { decision },
  });
}

export function listAudit(token: string, filters: AuditFilters = {}): Promise<AuditList> {
  return apiRequest<AuditList>("/audit", { token, query: { ...filters } });
}

export function getAuditSummary(token: string, filters: AuditFilters = {}): Promise<AuditSummary> {
  const { user_id, final_decision, risk_level, start_date, end_date } = filters;
  return apiRequest<AuditSummary>("/audit/summary", {
    token,
    query: { user_id, final_decision, risk_level, start_date, end_date },
  });
}

export function askPolicy(token: string, question: string): Promise<PolicyAnswer> {
  return apiRequest<PolicyAnswer>("/policy/ask", { method: "POST", token, body: { question } });
}

export function detectConflicts(
  token: string,
  options: { min_shared_terms?: number; max_candidates?: number } = {},
): Promise<PolicyConflicts> {
  return apiRequest<PolicyConflicts>("/policy/conflicts", { method: "POST", token, query: { ...options } });
}

export function explainDecision(token: string, requestId: string): Promise<DecisionExplanation> {
  return apiRequest<DecisionExplanation>(`/policy/explanations/${encodeURIComponent(requestId)}`, { token });
}

export function listPolicyDocuments(token: string): Promise<PolicyDocumentList> {
  return apiRequest<PolicyDocumentList>("/policy/documents", { token });
}

export function uploadPolicyDocument(token: string, file: File, title?: string): Promise<PolicyDocument> {
  const form = new FormData();
  form.append("file", file);
  if (title && title.trim() !== "") form.append("title", title.trim());
  return apiRequest<PolicyDocument>("/policy/documents", { method: "POST", token, body: form });
}

export function deletePolicyDocument(token: string, documentId: number): Promise<void> {
  return apiRequest<void>(`/policy/documents/${documentId}`, { method: "DELETE", token });
}