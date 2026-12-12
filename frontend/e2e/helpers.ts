import { expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";

export const WEB_URL = "http://localhost:3100";
export const API_URL = "http://127.0.0.1:8011";
export const PASSWORD = "Demo-Passw0rd-Change-Me";

const TOKEN_KEY = "governai.token";

export interface Session {
  context: BrowserContext;
  page: Page;
}

export async function loginToken(request: APIRequestContext, userId: string, password: string = PASSWORD): Promise<string> {
  const response = await request.post(`${API_URL}/auth/login`, { data: { user_id: userId, password } });
  expect(response.ok(), `signing in as ${userId} through the API`).toBeTruthy();
  const body = (await response.json()) as { access_token: string };
  return body.access_token;
}

/** A browser window already signed in as this user: the token is placed where the app keeps it. */
export async function openAs(browser: Browser, request: APIRequestContext, userId: string): Promise<Session> {
  const token = await loginToken(request, userId);
  const context = await browser.newContext({ baseURL: WEB_URL });
  await context.addInitScript(
    ({ key, value }) => {
      window.sessionStorage.setItem(key, value);
    },
    { key: TOKEN_KEY, value: token },
  );
  const page = await context.newPage();
  return { context, page };
}

export function uniqueId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

export interface Submitted {
  requestId: string;
  status: string;
}

export async function submitViaApi(request: APIRequestContext, userId: string, body: Record<string, string>): Promise<Submitted> {
  const token = await loginToken(request, userId);
  const response = await request.post(`${API_URL}/requests`, { headers: { Authorization: `Bearer ${token}` }, data: body });
  const json = (await response.json()) as { request_id: string; status: string };
  return { requestId: json.request_id, status: json.status };
}

export async function resolveViaApi(
  request: APIRequestContext,
  approverId: string,
  requestId: string,
  decision: "approved" | "rejected",
): Promise<string> {
  const token = await loginToken(request, approverId);
  const response = await request.post(`${API_URL}/requests/${encodeURIComponent(requestId)}/resolve`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { decision },
  });
  return ((await response.json()) as { status: string }).status;
}

/** user-003 asks for the Q4 Financial Report: it needs approval from user-004. Returns the request id. */
export async function submitEscalation(request: APIRequestContext): Promise<string> {
  const sent = await submitViaApi(request, "user-003", { resource_name: "Q4 Financial Report", request_id: uniqueId("e2e") });
  expect(sent.status, "the Q4 Financial Report request by user-003 should wait for approval").toBe("pending_approval");
  return sent.requestId;
}

/** Records every message the server sends this page over its WebSocket. Call before the page loads. */
export function captureFrames(page: Page): string[] {
  const frames: string[] = [];
  page.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => {
      frames.push(String(frame.payload));
    });
  });
  return frames;
}