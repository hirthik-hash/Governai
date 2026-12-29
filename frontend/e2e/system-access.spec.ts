import { expect, test } from "@playwright/test";

import { openAs } from "./helpers";

test("an ordinary user who opens the System page is told it is for administrators", async ({ browser, request }) => {
  const user = await openAs(browser, request, "user-001");
  await user.page.goto("/system");
  await expect(user.page.getByRole("heading", { name: "System health", exact: true })).toBeVisible();
  await expect(user.page.getByText("only available to administrators")).toBeVisible();
  await expect(user.page.getByText("Forbidden")).toHaveCount(0);
});