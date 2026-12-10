import { apiRequest } from "@/lib/api";

// Shapes of GET /requests/lifecycle (backend/api/lifecycle_schemas.py).

export type Stage = "in_progress" | "awaiting_approval" | "granted" | "denied" | "blocked";

export interface LifecycleItem {
  request_id: string;
  user_id: string | null;
  resource_id: string | null;
  started_at: string;
  updated_at: string;
  steps: number;
  current_state: string | null;
  stage: string;
  finished: boolean;
  pending: boolean;
  final_decision: string | null;
}

export interface LifecycleList {
  total: number;
  count: number;
  stage_counts: Record<string, number>;
  items: LifecycleItem[];
}

export interface StageInfo {
  id: Stage;
  label: string;
  hint: string;
  bar: string;
}

export const STAGES: StageInfo[] = [
  { id: "in_progress", label: "In progress", hint: "Moving through the workflow", bar: "bg-zinc-400" },
  { id: "awaiting_approval", label: "Awaiting approval", hint: "Waiting for a human decision", bar: "bg-amber-500" },
  { id: "granted", label: "Granted", hint: "Access was granted", bar: "bg-emerald-500" },
  { id: "denied", label: "Denied", hint: "Access was denied", bar: "bg-red-500" },
  { id: "blocked", label: "Blocked", hint: "Held back by safe mode", bar: "bg-orange-500" },
];

export function stageLabel(stage: string): string {
  return STAGES.find((s) => s.id === stage)?.label ?? stage;
}

export function listLifecycle(token: string, limit: number): Promise<LifecycleList> {
  return apiRequest<LifecycleList>("/requests/lifecycle", { token, query: { limit } });
}