import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

import { API_URL, loginToken, openAs, PASSWORD, submitViaApi, uniqueId } from "./helpers";

const NEW_PASSWORD = "Another-Passw0rd-Test-1";

/** A new person, created through the API with the shared demo password. */
async function createPerson(request: APIRequestContext, id: string): Promise<void> {
  const token = await loginToken(request, "user-007");
  const response = await request.post(`${API_URL}/admin/users`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { id, name: `Person ${id}`, department: "finance", role: "Analyst", clearance_level: 1, password: PASSWORD },
  });
  expect(response.status(), await response.text()).toBe(201);
}

async function adminOnPeoplePage(browser: Browser, request: APIRequestContext): Promise<Page> {
  const admin = await openAs(browser, request, "user-007");
  await admin.page.goto("/admin/people");
  await expect(admin.page.getByRole("heading", { name: "People", exact: true })).toBeVisible();
  return admin.page;
}

async function startEditing(page: Page, id: string): Promise<void> {
  await page.getByRole("button", { name: `Edit ${id}`, exact: true }).click();
  await expect(page.getByRole("heading", { name: new RegExp(id) })).toBeVisible();
}

test("an administrator adds a person through the form, and that person can sign in", async ({ browser, request }) => {
  const page = await adminOnPeoplePage(browser, request);
  const id = uniqueId("e2e-new");

  await page.getByRole("button", { name: "Add a person" }).click();
  await page.getByLabel("User ID").fill(id);
  await page.getByLabel("Name", { exact: true }).fill("Newly Added");
  await page.getByLabel("Department").fill("finance");
  await page.getByLabel("Job title").fill("Analyst");
  await page.getByRole("button", { name: "Create person" }).click();

  const notice = page.getByTestId("notice");
  await expect(notice).toContainText(`Created ${id}.`);
  const password = ((await notice.innerText()).split("shown once:")[1] ?? "").trim();
  expect(password.length).toBeGreaterThanOrEqual(12);
  expect(await loginToken(request, id, password)).toBeTruthy();
  await expect(page.getByRole("row").filter({ hasText: id })).toBeVisible();
});

test("blocking a person denies their next request, and unblocking restores access", async ({ browser, request }) => {
  const id = uniqueId("e2e-block");
  await createPerson(request, id);
  const page = await adminOnPeoplePage(browser, request);
  await startEditing(page, id);

  await page.getByRole("button", { name: "Block this person" }).click();
  await expect(page.getByTestId("notice")).toContainText(`${id} is now blocked.`);
  expect((await submitViaApi(request, id, { resource_name: "Employee Handbook" })).status).toBe("denied");

  await page.getByRole("button", { name: "Unblock this person" }).click();
  await expect(page.getByTestId("notice")).toContainText(`${id} is no longer blocked.`);
  expect((await submitViaApi(request, id, { resource_name: "Employee Handbook" })).status).toBe("granted");
});

test("making someone an administrator gives them the admin pages at once", async ({ browser, request }) => {
  const id = uniqueId("e2e-promote");
  await createPerson(request, id);
  const page = await adminOnPeoplePage(browser, request);
  await startEditing(page, id);

  await page.getByRole("button", { name: "Make administrator" }).click();
  await expect(page.getByTestId("notice")).toContainText(`${id} is now an administrator.`);

  const person = await openAs(browser, request, id);
  await person.page.goto("/admin/people");
  await expect(person.page.getByRole("heading", { name: "People", exact: true })).toBeVisible();
  await expect(person.page.getByRole("button", { name: "Add a person" })).toBeVisible();
});

test("nobody can change their own administrator role or block themselves", async ({ browser, request }) => {
  const page = await adminOnPeoplePage(browser, request);
  await startEditing(page, "user-007");

  await expect(page.getByRole("button", { name: "Remove administrator" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Block this person" })).toBeDisabled();
});

test("the People page is in the sidebar for administrators only", async ({ browser, request }) => {
  const user = await openAs(browser, request, "user-001");
  await user.page.goto("/");
  const userNav = user.page.getByRole("navigation", { name: "Main" });
  await expect(userNav.getByRole("link", { name: "Overview", exact: true })).toBeVisible();
  await expect(userNav.getByRole("link", { name: "People", exact: true })).toHaveCount(0);
  await user.page.goto("/admin/people");
  await expect(user.page.getByText("only available to administrators")).toBeVisible();

  const admin = await openAs(browser, request, "user-007");
  await admin.page.goto("/");
  await expect(admin.page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "People", exact: true })).toBeVisible();
});

test("a person changes their own password on the Settings page", async ({ browser, request }) => {
  const id = uniqueId("e2e-pw");
  await createPerson(request, id);
  const person = await openAs(browser, request, id);
  await person.page.goto("/settings");

  await person.page.getByLabel("Current password").fill(PASSWORD);
  await person.page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await person.page.getByLabel("Repeat it").fill(NEW_PASSWORD);
  await person.page.getByRole("button", { name: "Change password" }).click();

  await expect(person.page.getByText("Your password was changed.")).toBeVisible();
  expect(await loginToken(request, id, NEW_PASSWORD)).toBeTruthy();
  const old = await request.post(`${API_URL}/auth/login`, { data: { user_id: id, password: PASSWORD } });
  expect(old.status()).toBe(401);
});

test("a wrong current password is refused with a readable message", async ({ browser, request }) => {
  const id = uniqueId("e2e-pwwrong");
  await createPerson(request, id);
  const person = await openAs(browser, request, id);
  await person.page.goto("/settings");

  await person.page.getByLabel("Current password").fill("not-the-right-password-1");
  await person.page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await person.page.getByLabel("Repeat it").fill(NEW_PASSWORD);
  await person.page.getByRole("button", { name: "Change password" }).click();

  await expect(person.page.getByText("The current password is not correct.")).toBeVisible();
  expect(await loginToken(request, id, PASSWORD)).toBeTruthy();
});