import { expect, test } from "@playwright/test";

import { openAs, submitEscalation, submitViaApi, uniqueId } from "./helpers";

test("the audit log lists a decided request", async ({ browser, request }) => {
  const sent = await submitViaApi(request, "user-007", { resource_id: "resource-001", request_id: uniqueId("e2e-audit") });
  expect(sent.status).toBe("granted");

  const { context, page } = await openAs(browser, request, "user-007");
  await page.goto("/audit");

  await expect(page.getByText(sent.requestId)).toBeVisible();
  await context.close();
});

test("the workflow lifecycle shows a request that is waiting for approval", async ({ browser, request }) => {
  const requestId = await submitEscalation(request);

  const { context, page } = await openAs(browser, request, "user-007");
  await page.goto("/lifecycle");

  const row = page.getByRole("row").filter({ hasText: requestId });
  await expect(row).toBeVisible();
  await expect(row.getByText("Awaiting approval")).toBeVisible();
  await context.close();
});

test("the governance console draws the FSM and the request's path", async ({ browser, request }) => {
  const requestId = await submitEscalation(request);

  const { context, page } = await openAs(browser, request, "user-007");
  await page.goto(`/console?request=${encodeURIComponent(requestId)}`);

  await expect(page.getByRole("img", { name: "GovernanceFSM state diagram" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Request timeline" }).getByRole("listitem")).toHaveCount(5);
  await context.close();
});

test("agent monitoring lists the seven agents", async ({ browser, request }) => {
  const { context, page } = await openAs(browser, request, "user-007");
  await page.goto("/agents");

  await expect(page.getByRole("heading", { name: "Agent monitoring" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3 })).toHaveCount(7);
  // The AI agent depends on Ollama being up; the other six must always be healthy.
  await expect.poll(() => page.getByText("Healthy", { exact: true }).count()).toBeGreaterThanOrEqual(6);
  await context.close();
});

test("system health reports the real database check", async ({ browser, request }) => {
  const { context, page } = await openAs(browser, request, "user-007");
  await page.goto("/system");

  await expect(page.getByText("Database answered a test query")).toBeVisible();
  await context.close();
});

test("policy Q&A says plainly when the library is empty", async ({ browser, request }) => {
  const { context, page } = await openAs(browser, request, "user-001");
  await page.goto("/policy");
  await page.getByLabel("Ask a policy question").fill("What is the dress code?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();

  await expect(page.getByText("No policy documents have been uploaded yet")).toBeVisible();
  await context.close();
});

test("the theme choice applies at once and is remembered", async ({ browser, request }) => {
  const { context, page } = await openAs(browser, request, "user-001");
  await page.goto("/settings");
  const html = page.locator("html");
  const dark = /(^|\s)dark(\s|$)/;

  await page.getByRole("radio", { name: /^Dark/ }).check();
  await expect(html).toHaveClass(dark);

  await page.reload();
  await expect(html).toHaveClass(dark);

  await page.getByRole("radio", { name: /^Light/ }).check();
  await expect(html).not.toHaveClass(dark);
  await context.close();
});