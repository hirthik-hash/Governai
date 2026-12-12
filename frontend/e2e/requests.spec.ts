import { expect, test } from "@playwright/test";

import { openAs } from "./helpers";

test("an escalated request is approved and the requester can follow it", async ({ browser, request }) => {
  const requester = await openAs(browser, request, "user-003");
  await requester.page.goto("/requests/new");
  await requester.page.getByLabel("Resource").fill("Q4 Financial Report");
  await requester.page.getByRole("button", { name: "Submit request" }).click();
  await expect(requester.page.getByText("Sent to an approver for a human decision.")).toBeVisible();
  const requestId = (await requester.page.getByText("Request ID", { exact: true }).locator("xpath=following-sibling::dd[1]").innerText()).trim();
  expect(requestId).toMatch(/^req-/);

  const approver = await openAs(browser, request, "user-004");
  await approver.page.goto("/approvals");
  const card = approver.page.locator("li").filter({ hasText: requestId });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Approve" }).click();
  await expect(approver.page.getByText(`${requestId}: Access granted.`)).toBeVisible();

  await requester.page.goto(`/console?request=${encodeURIComponent(requestId)}`);
  await expect(requester.page.getByText("GRANTED", { exact: true })).toBeVisible();
  await expect(requester.page.getByRole("list", { name: "Request timeline" }).getByRole("listitem")).toHaveCount(8);

  await requester.context.close();
  await approver.context.close();
});

test("a blacklisted user is denied", async ({ browser, request }) => {
  const { context, page } = await openAs(browser, request, "user-009");
  await page.goto("/requests/new");
  await page.getByLabel("Resource").fill("Employee Handbook");
  await page.getByRole("button", { name: "Submit request" }).click();

  await expect(page.getByText("Access denied.")).toBeVisible();
  await context.close();
});

test("an ambiguous request asks which resource is meant, and the choice is followed through", async ({ browser, request }) => {
  const { context, page } = await openAs(browser, request, "user-001");
  await page.goto("/requests/new");
  await page.getByLabel("Resource").fill("Employee");
  await page.getByRole("button", { name: "Submit request" }).click();

  await expect(page.getByText("More detail is needed: several resources matched.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Employee Handbook/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Employee Salary Records/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Employee Benefits Guide/ })).toBeVisible();

  await page.getByRole("button", { name: /Employee Handbook/ }).click();
  await expect(page.getByText("Access granted.")).toBeVisible();
  await context.close();
});

test("submitting without a resource is refused in the form", async ({ browser, request }) => {
  const { context, page } = await openAs(browser, request, "user-001");
  await page.goto("/requests/new");
  await page.getByRole("button", { name: "Submit request" }).click();

  await expect(page.getByText("Enter the name of the resource you need.")).toBeVisible();
  await context.close();
});