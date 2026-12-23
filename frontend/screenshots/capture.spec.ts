// Captures the README gallery into docs/images. Run with: npm run screenshots (see playwright.screenshots.config.ts).
// It is self-contained on purpose (nothing is imported from e2e/), so the Docker build and the type check never
// depend on the end-to-end helpers.
import fs from "node:fs";
import path from "node:path";

import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

const WEB_URL = "http://localhost:3100";
const API_URL = "http://127.0.0.1:8011";
const PASSWORD = "Demo-Passw0rd-Change-Me";
const TOKEN_KEY = "governai.token";
const VIEWPORT = { width: 1440, height: 900 };
const OUT_DIR = path.resolve(__dirname, "..", "..", "docs", "images");

interface Submitted {
  requestId: string;
  status: string;
}

function uniqueId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

async function loginToken(request: APIRequestContext, userId: string): Promise<string> {
  const response = await request.post(`${API_URL}/auth/login`, { data: { user_id: userId, password: PASSWORD } });
  expect(response.ok(), `signing in as ${userId} through the API`).toBeTruthy();
  return ((await response.json()) as { access_token: string }).access_token;
}

async function submit(request: APIRequestContext, userId: string, body: Record<string, string>): Promise<Submitted> {
  const token = await loginToken(request, userId);
  const response = await request.post(`${API_URL}/requests`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { ...body, request_id: uniqueId("shot") },
  });
  const json = (await response.json()) as { request_id: string; status: string };
  return { requestId: json.request_id, status: json.status };
}

async function decide(request: APIRequestContext, approverId: string, requestId: string, decision: "approved" | "rejected"): Promise<string> {
  const token = await loginToken(request, approverId);
  const response = await request.post(`${API_URL}/requests/${encodeURIComponent(requestId)}/resolve`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { decision },
  });
  return ((await response.json()) as { status: string }).status;
}

/** A browser window already signed in as this user: the token is placed where the app keeps it. */
async function openAs(browser: Browser, request: APIRequestContext, userId: string): Promise<Page> {
  const token = await loginToken(request, userId);
  const context = await browser.newContext({ baseURL: WEB_URL, viewport: VIEWPORT });
  await context.addInitScript(
    ({ key, value }) => {
      window.sessionStorage.setItem(key, value);
    },
    { key: TOKEN_KEY, value: token },
  );
  return context.newPage();
}

async function snap(page: Page, file: string, fullPage = false): Promise<void> {
  await page.waitForTimeout(700); // let fonts and the live connection settle
  await page.screenshot({ path: path.join(OUT_DIR, file), animations: "disabled", caret: "hide", fullPage });
}

/** Opens a page, waits for its heading and the live indicator (neither is fatal), then captures it. */
async function shoot(page: Page, address: string, file: string, heading: string, ready?: () => Promise<void>, fullPage = true): Promise<void> {
  await page.goto(address);
  await page.getByRole("heading", { name: heading }).first().waitFor({ timeout: 15_000 }).catch(() => undefined);
  await page.getByText("Live updates on").first().waitFor({ timeout: 10_000 }).catch(() => undefined);
  if (ready) await ready();
  await snap(page, file, fullPage);
}

test("capture the README gallery", async ({ browser, request }) => {
  test.setTimeout(240_000);
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // A small story, so the pages have something to show.
  for (const userId of ["user-001", "user-002", "user-005", "user-006", "user-008", "user-010"]) {
    await submit(request, userId, { resource_name: "Employee Handbook" });
  }
  await submit(request, "user-017", { resource_id: "resource-018" });
  const blocked = await submit(request, "user-009", { resource_name: "Employee Handbook" });
  expect(blocked.status, "a blacklisted user is denied").toBe("denied");
  const approved = await submit(request, "user-003", { resource_name: "Q4 Financial Report" });
  expect(approved.status, "the Q4 Financial Report needs approval").toBe("pending_approval");
  expect(await decide(request, "user-004", approved.requestId, "approved")).toBe("granted");
  const waiting = await submit(request, "user-003", { resource_name: "Q4 Financial Report" });
  expect(waiting.status).toBe("pending_approval");

  // The administrator's pages.
  const admin = await openAs(browser, request, "user-007");
  await shoot(admin, "/", "01-overview.png", "Overview");
  await shoot(admin, "/approvals", "03-escalation-center.png", "Escalation center", async () => {
    await expect(admin.getByText(waiting.requestId).first()).toBeVisible();
  });
  await shoot(admin, "/audit", "04-audit-log.png", "Audit log", async () => {
    await expect(admin.getByText(approved.requestId).first()).toBeVisible();
  });
  await shoot(admin, "/lifecycle", "05-workflow-lifecycle.png", "Workflow lifecycle", async () => {
    await expect(admin.getByText("Awaiting approval").first()).toBeVisible();
  });
  await shoot(admin, `/console?request=${encodeURIComponent(approved.requestId)}`, "06-governance-console.png", "Governance console", async () => {
    await expect(admin.getByRole("img", { name: "GovernanceFSM state diagram" })).toBeVisible();
    await expect(admin.getByRole("list", { name: "Request timeline" }).getByRole("listitem")).toHaveCount(8);
  });
  await shoot(admin, "/security", "07-security-and-anomalies.png", "Security & anomalies");
  await shoot(admin, `/explain?request=${encodeURIComponent(approved.requestId)}`, "08-explainability.png", "Explainability center");
  await shoot(admin, "/agents", "09-agent-monitoring.png", "Agent monitoring", async () => {
    await expect(admin.getByRole("heading", { level: 3 })).toHaveCount(7);
  });
  await shoot(admin, "/system", "10-system-health.png", "System health", async () => {
    await expect(admin.getByText("Database answered a test query")).toBeVisible();
  });

  // Administration: a few changes through the API first, so the pages and the activity log have something to show.
  const adminToken = await loginToken(request, "user-007");
  const adminHeaders = { Authorization: `Bearer ${adminToken}` };
  const send = async (method: "post" | "patch" | "put", url: string, data: Record<string, unknown>): Promise<void> => {
    const response = await request[method](`${API_URL}${url}`, { headers: adminHeaders, data });
    expect(response.ok(), `${method.toUpperCase()} ${url}`).toBeTruthy();
  };
  await send("post", "/admin/users", { id: "demo-nina", name: "Nina Alvarez", department: "engineering", role: "Platform Engineer", clearance_level: 2, reports_to: "user-002", password: PASSWORD });
  await send("patch", "/admin/users/user-005", { clearance_level: 2 });
  await send("patch", "/admin/users/user-008", { is_blacklisted: true });
  await send("patch", "/admin/users/user-008", { is_blacklisted: false });
  await send("post", "/admin/users/demo-nina/password", {});
  await send("post", "/admin/resources", { id: "res-it-handbook", name: "IT Security Handbook", department: "engineering", sensitivity: "internal", resource_type: "document" });
  await send("patch", "/admin/resources/resource-007", { sensitivity: "internal" });

  await shoot(admin, "/admin/people", "13-people.png", "People", async () => {
    await admin.getByRole("button", { name: "Edit user-003", exact: true }).click();
    await expect(admin.getByRole("heading", { name: /Edit .*user-003/ })).toBeVisible();
  });
  await shoot(admin, "/admin/resources", "14-resources.png", "Resources", async () => {
    await expect(admin.getByRole("row").filter({ hasText: "res-it-handbook" })).toBeVisible();
  });
  await shoot(admin, "/admin/activity", "15-admin-activity.png", "Admin activity", async () => {
    await expect(admin.getByRole("row").filter({ hasText: "Reset a password" }).first()).toBeVisible();
  });
  await shoot(admin, "/settings", "16-change-password.png", "Settings");

  // The same overview in dark mode (last, because the choice is remembered by this window).
  await admin.goto("/settings");
  await admin.getByRole("radio", { name: /^Dark/ }).check();
  await shoot(admin, "/", "02-overview-dark.png", "Overview");

  // An ordinary user's request form.
  const user = await openAs(browser, request, "user-001");
  await user.goto("/requests/new");
  await user.getByLabel("Resource").fill("Employee Handbook");
  await user.getByRole("button", { name: "Submit request" }).click();
  await expect(user.getByText("Access granted.")).toBeVisible();
  await snap(user, "11-request-granted.png");

  await user.goto("/requests/new");
  await user.getByLabel("Resource").fill("Employee");
  await user.getByRole("button", { name: "Submit request" }).click();
  await expect(user.getByText("More detail is needed: several resources matched.")).toBeVisible();
  await expect(user.getByRole("button", { name: /Employee Handbook/ })).toBeVisible();
  await snap(user, "12-request-clarification.png");
});