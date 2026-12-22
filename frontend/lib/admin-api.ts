// Calls to the administration routes and the password change (Phase 9).
import { apiRequest } from "@/lib/api";
import type {
  AdminActivity,
  AdminResource,
  AdminResourceEdit,
  AdminResourceList,
  AdminUser,
  AdminUserEdit,
  AdminUserList,
  NewAdminResource,
  NewAdminUser,
  NewAdminUserResult,
  PasswordChange,
  PasswordResetResult,
} from "@/lib/types";

const enc = encodeURIComponent;

export function listAdminUsers(token: string): Promise<AdminUserList> {
  return apiRequest<AdminUserList>("/admin/users", { token });
}

export function createAdminUser(token: string, body: NewAdminUser): Promise<NewAdminUserResult> {
  return apiRequest<NewAdminUserResult>("/admin/users", { method: "POST", token, body });
}

export function editAdminUser(token: string, userId: string, body: AdminUserEdit): Promise<AdminUser> {
  return apiRequest<AdminUser>(`/admin/users/${enc(userId)}`, { method: "PATCH", token, body });
}

export function setUserRole(token: string, userId: string, role: "user" | "admin"): Promise<AdminUser> {
  return apiRequest<AdminUser>(`/admin/users/${enc(userId)}/role`, { method: "PUT", token, body: { role } });
}

/** Leave password out to have one generated; it comes back once in the result. */
export function resetUserPassword(token: string, userId: string, password?: string): Promise<PasswordResetResult> {
  return apiRequest<PasswordResetResult>(`/admin/users/${enc(userId)}/password`, {
    method: "POST",
    token,
    body: password ? { password } : {},
  });
}

export function listAdminResources(token: string): Promise<AdminResourceList> {
  return apiRequest<AdminResourceList>("/admin/resources", { token });
}

export function createAdminResource(token: string, body: NewAdminResource): Promise<AdminResource> {
  return apiRequest<AdminResource>("/admin/resources", { method: "POST", token, body });
}

export function editAdminResource(token: string, resourceId: string, body: AdminResourceEdit): Promise<AdminResource> {
  return apiRequest<AdminResource>(`/admin/resources/${enc(resourceId)}`, { method: "PATCH", token, body });
}

export function listAdminActivity(
  token: string,
  query: { limit?: number; offset?: number; target_id?: string } = {},
): Promise<AdminActivity> {
  return apiRequest<AdminActivity>("/admin/activity", { token, query });
}

export function changeOwnPassword(token: string, body: PasswordChange): Promise<{ status: string }> {
  return apiRequest<{ status: string }>("/auth/change-password", { method: "POST", token, body });
}