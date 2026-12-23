import { expect, test, type APIRequestContext } from "@playwright/test";

import { API_URL, loginToken, openAs, PASSWORD, submitViaApi, uniqueId } from "./helpers";

async function adminHeaders(request: APIRequestContext): Promise<{ Authorization: string }> {
  return { Authorization: `Bearer ${await loginToken(request, "user-007")}` };
}

test("an administrator adds a resource, and it can be requested by name at once", async ({ browser, request }) => {
  const admin = await openAs(browser, request, "user-007");
  const id = uniqueId("e2e-res");
  const name = `Zephyr Handbook ${id}`;
  await admin.page.goto("/admin/resources");
  await expect(admin.page.getByRole("heading", { name: "Resources", exact: true })).toBeVisible();

  await admin.page.getByRole("button", { name: "Add a resource" }).click();
  await admin.page.getByLabel("Resource ID").fill(id);
  await admin.page.getByLabel("Name", { exact: true }).fill(name);
  await admin.page.getByLabel("Department").fill("hr");
  await admin.page.getByLabel("Type").fill("document");
  await admin.page.getByRole("button", { name: "Create resource" }).click();

  await expect(admin.page.getByTestId("notice")).toContainText(`Added ${id}.`);
  await expect(admin.page.getByRole("row").filter({ hasText: id })).toBeVisible();
  expect((await submitViaApi(request, "user-001", { resource_name: name })).status).toBe("granted");
});

test("raising a resource's sensitivity changes the next decision", async ({ browser, request }) => {
  const id = uniqueId("e2e-sens");
  const name = `Quartz Report ${id}`;
  const created = await request.post(`${API_URL}/admin/resources`, {
    headers: await adminHeaders(request),
    data: { id, name, department: "hr", sensitivity: "public", resource_type: "document" },
  });
  expect(created.status(), await created.text()).toBe(201);
  expect((await submitViaApi(request, "user-001", { resource_name: name })).status).toBe("granted");

  const admin = await openAs(browser, request, "user-007");
  await admin.page.goto("/admin/resources");
  await admin.page.getByRole("button", { name: `Edit ${id}`, exact: true }).click();
  await admin.page.getByLabel("Sensitivity").selectOption("top_secret");
  await admin.page.getByRole("button", { name: "Save changes" }).click();

  await expect(admin.page.getByTestId("notice")).toContainText(`Saved changes to ${id}.`);
  expect((await submitViaApi(request, "user-001", { resource_name: name })).status).not.toBe("granted");
});

test("the admin activity page lists what was changed", async ({ browser, request }) => {
  const id = uniqueId("e2e-log");
  const headers = await adminHeaders(request);
  const created = await request.post(`${API_URL}/admin/users`, {
    headers,
    data: { id, name: `Person ${id}`, department: "finance", role: "Analyst", clearance_level: 1, password: PASSWORD },
  });
  expect(created.status(), await created.text()).toBe(201);
  const promoted = await request.put(`${API_URL}/admin/users/${id}/role`, { headers, data: { role: "admin" } });
  expect(promoted.status(), await promoted.text()).toBe(200);

  const admin = await openAs(browser, request, "user-007");
  await admin.page.goto("/admin/activity");
  await expect(admin.page.getByRole("heading", { name: "Admin activity", exact: true })).toBeVisible();
  await admin.page.getByLabel("Filter by ID").fill(id);
  await admin.page.getByRole("button", { name: "Apply" }).click();

  await expect(admin.page.getByRole("row").filter({ hasText: "Added a person" })).toBeVisible();
  await expect(admin.page.getByRole("row").filter({ hasText: "Changed a role" })).toBeVisible();
});

test("an ordinary user is told the Resources and Admin activity pages are for administrators", async ({ browser, request }) => {
  const user = await openAs(browser, request, "user-001");
  const nav = user.page.getByRole("navigation", { name: "Main" });

  await user.page.goto("/admin/resources");
  await expect(user.page.getByText("only available to administrators")).toBeVisible();
  await expect(nav.getByRole("link", { name: "Resources", exact: true })).toHaveCount(0);

  await user.page.goto("/admin/activity");
  await expect(user.page.getByText("only available to administrators")).toBeVisible();
  await expect(nav.getByRole("link", { name: "Admin activity", exact: true })).toHaveCount(0);
});