// Shapes of the backend's JSON responses (backend/api/schemas.py), written by
// hand from the OpenAPI spec. Records the spec leaves as plain objects stay
// loosely typed until a screen needs their fields.

export type LooseRecord = Record<string, unknown>;

export interface HealthResponse {
  status: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

export interface CurrentUser {
  user_id: string;
  name: string;
  department: string;
  role: string;
  clearance_level: number;
  api_role: string;
}

export interface HealthCheckItem {
  name: string;
  healthy: boolean;
  detail: string;
}

export interface SystemHealth {
  system_state: string;
  safe_mode: boolean;
  overall_healthy: boolean;
  checks: HealthCheckItem[];
  unhealthy_checks: string[];
}

export interface EvaluateResult extends SystemHealth {
  fsm_transitioned: boolean;
  critical_failure_detected: boolean;
}

export interface RequestSubmission {
  user_id?: string | null;
  request_id?: string | null;
  resource_id?: string | null;
  resource_name?: string | null;
  urgency?: string | null;
  location?: string | null;
}

export interface PipelineResponse {
  request_id: string;
  status: string;
  fsm_state?: string;
  candidate_resource_ids?: string[];
  notification?: LooseRecord | null;
  audit_record?: LooseRecord | null;
  errors?: string[];
}

export interface PendingEscalations {
  count: number;
  pending: LooseRecord[];
}

export type ResolveDecision = "approved" | "rejected";

export type AuditSortKey =
  | "timestamp"
  | "request_id"
  | "user_id"
  | "risk_score"
  | "risk_level"
  | "final_decision";

export type AuditFilters = {
  user_id?: string;
  final_decision?: string;
  risk_level?: string;
  start_date?: string;
  end_date?: string;
  sort_by?: AuditSortKey;
  descending?: boolean;
};

export interface AuditList {
  count: number;
  records: LooseRecord[];
}

export interface AuditSummary {
  total_requests: number;
  decision_breakdown: Record<string, number>;
  average_risk_score: number;
  escalation_rate: number;
}

export interface PolicyAnswer {
  answer?: string;
  excerpts?: LooseRecord[];
  chunks_considered?: number;
  grounded?: boolean;
  citations_found?: number[];
  invalid_citations?: number[];
  grounding_warning?: boolean;
  reasoning?: string;
}

export interface PolicyConflicts {
  conflicts?: LooseRecord[];
  candidates_checked?: number;
  candidates_skipped?: number;
  undetermined?: number;
  chunks_considered?: number;
  reasoning?: string;
}

export interface DecisionExplanation {
  request_id: string;
  narrative: string;
  final_decision: string;
  outcome_consistent: boolean;
  records_found?: number;
  reasoning?: string;
}

export interface PolicyDocument {
  id: number;
  title: string;
  source_filename: string;
  uploaded_at: string;
  chunk_count: number;
}

export interface PolicyDocumentList {
  count: number;
  documents?: PolicyDocument[];
}

// ---- Administration (Phase 9) ----

export interface AdminUser {
  id: string;
  name: string;
  department: string;
  role: string;
  clearance_level: number;
  is_blacklisted: boolean;
  reports_to: string;
  api_role: string;
  can_sign_in: boolean;
}

export interface AdminUserList {
  count: number;
  users: AdminUser[];
}

export interface NewAdminUser {
  id: string;
  name: string;
  department: string;
  role: string;
  clearance_level: number;
  reports_to?: string;
  is_blacklisted?: boolean;
  admin?: boolean;
  password?: string;
}

export interface NewAdminUserResult {
  user: AdminUser;
  generated_password: string | null;
}

export interface AdminUserEdit {
  name?: string;
  department?: string;
  role?: string;
  clearance_level?: number;
  reports_to?: string;
  is_blacklisted?: boolean;
}

export interface PasswordResetResult {
  generated_password: string | null;
}

export interface AdminResource {
  id: string;
  name: string;
  department: string;
  sensitivity: string;
  resource_type: string;
  required_clearance: number;
}

export interface AdminResourceList {
  count: number;
  resources: AdminResource[];
}

export interface NewAdminResource {
  id: string;
  name: string;
  department: string;
  sensitivity: string;
  resource_type: string;
}

export interface AdminResourceEdit {
  name?: string;
  department?: string;
  sensitivity?: string;
  resource_type?: string;
}

export interface AdminAction {
  id: number;
  timestamp: string;
  actor_user_id: string;
  action: string;
  target_type: string;
  target_id: string;
  details: Record<string, unknown>;
}

export interface AdminActivity {
  count: number;
  items: AdminAction[];
}

export interface PasswordChange {
  current_password: string;
  new_password: string;
}