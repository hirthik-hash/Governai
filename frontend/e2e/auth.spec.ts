import { expect, test, type Page } from "@playwright/test";

import { openAs, PASSWORD } from "./helpers";

const EVERYONE = [
  "Overview",
  "New request",
  "Escalation center",
  "Governance console",
  "Workflow lifecycle",
  "Explainability center",
  "Policy Q&A",
  "Settings",
];
const ADMINS_ONLY = ["Audit log", "Security & anomalies", "Agent monitoring", "Policy library", "System health"];

async function signInThroughTheForm(page: Page, userId: string, password: string): Promise<void> {
  await page.goto("/");
  await page.getByLabel("User ID").fill(userId);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("signed out, the sign-in screen is shown and the backend is reachable", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText("Backend reachable")).toBeVisible();
});

test("a wrong password shows a readable message and keeps the form", async ({ page }) => {
  await signInThroughTheForm(page, "user-001", "not-the-password");

  await expect(page.getByText("Wrong user ID or password.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("signing in survives a reload, and signing out ends the session", async ({ page }) => {
  await signInThroughTheForm(page, "user-001", PASSWORD);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("a regular user sees only the pages they may use", async ({ browser, request }) => {
  const { context, page } = await openAs(browser, request, "user-001");
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });

  for (const name of EVERYONE) await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
  for (const name of ADMINS_ONLY) await expect(nav.getByRole("link", { name, exact: true })).toHaveCount(0);
  await context.close();
});

test("an admin sees every page", async ({ browser, request }) => {
  const { context, page } = await openAs(browser, request, "user-007");
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });

  for (const name of [...EVERYONE, ...ADMINS_ONLY]) await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
  await context.close();
});

test("a regular user who types an admin page address is told it is admin only", async ({ browser, request }) => {
  const { context, page } = await openAs(browser, request, "user-001");

  for (const url of ["/audit", "/agents", "/security", "/policy/library"]) {
    await page.goto(url);
    await expect(page.getByText("only available to administrators")).toBeVisible();
  }
  await context.close();
});