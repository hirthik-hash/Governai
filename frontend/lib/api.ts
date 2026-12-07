import { API_BASE_URL } from "@/lib/config";
import type { CurrentUser, HealthResponse, TokenResponse } from "@/lib/types";

/** A failed API call. status 0 means the server could not be reached at all. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "DELETE";
  token?: string | null;
  body?: unknown;
}

// FastAPI reports errors as {"detail": "..."}; a 422 validation error has a
// list there instead, which is not worth showing raw to a person.
function messageFrom(payload: unknown, fallback: string): string {
  if (typeof payload === "object" && payload !== null && "detail" in payload) {
    const detail = (payload as { detail: unknown }).detail;
    if (typeof detail === "string") return detail;
  }
  return fallback;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", token, body } = options;

  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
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
    throw new ApiError(response.status, messageFrom(payload, `Request failed (${response.status})`));
  }
  return payload as T;
}

export function getHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/healthz");
}

export function login(userId: string, password: string): Promise<TokenResponse> {
  return apiRequest<TokenResponse>("/auth/login", {
    method: "POST",
    body: { user_id: userId, password },
  });
}

export function getCurrentUser(token: string): Promise<CurrentUser> {
  return apiRequest<CurrentUser>("/auth/me", { token });
}