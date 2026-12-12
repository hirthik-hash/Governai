import { expect, test } from "@playwright/test";

import { captureFrames, openAs, resolveViaApi, submitEscalation } from "./helpers";

test("the escalation center follows a request live, from waiting to decided", async ({ browser, request }) => {
  test.setTimeout(60_000);
  const admin = await openAs(browser, request, "user-007");
  await admin.page.goto("/approvals");
  await expect(admin.page.getByText("Live updates on")).toBeVisible();
  const waiting = admin.page.locator("section").filter({ has: admin.page.getByRole("heading", { name: "Waiting for a decision" }) });

  const requestId = await submitEscalation(request);
  await expect(waiting.locator("li").filter({ hasText: requestId })).toBeVisible();

  await resolveViaApi(request, "user-004", requestId, "approved");
  await expect(waiting.locator("li").filter({ hasText: requestId })).toHaveCount(0);
  await expect(admin.page.getByRole("row").filter({ hasText: requestId })).toBeVisible();
  await admin.context.close();
});

test("a requester's open timeline grows by itself when the request is approved", async ({ browser, request }) => {
  test.setTimeout(60_000);
  const requestId = await submitEscalation(request);
  const requester = await openAs(browser, request, "user-003");
  await requester.page.goto(`/console?request=${encodeURIComponent(requestId)}`);
  await expect(requester.page.getByText("Live updates on")).toBeVisible();
  const steps = requester.page.getByRole("list", { name: "Request timeline" }).getByRole("listitem");
  await expect(steps).toHaveCount(5);

  await resolveViaApi(request, "user-004", requestId, "approved");

  await expect(steps).toHaveCount(8);
  await requester.context.close();
});

test("live events reach the people involved and nobody else", async ({ browser, request }) => {
  test.setTimeout(60_000);
  const outsider = await openAs(browser, request, "user-001");
  const outsiderFrames = captureFrames(outsider.page);
  const admin = await openAs(browser, request, "user-007");
  const adminFrames = captureFrames(admin.page);
  await outsider.page.goto("/");
  await admin.page.goto("/");
  await expect(outsider.page.getByText("Live updates on")).toBeVisible();
  await expect(admin.page.getByText("Live updates on")).toBeVisible();

  const requestId = await submitEscalation(request);

  await expect.poll(() => adminFrames.some((frame) => frame.includes(requestId))).toBe(true);
  await outsider.page.waitForTimeout(1500);
  expect(outsiderFrames.some((frame) => frame.includes(requestId))).toBe(false);
  await outsider.context.close();
  await admin.context.close();
});