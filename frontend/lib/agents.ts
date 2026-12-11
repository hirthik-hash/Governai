import { apiRequest } from "@/lib/api";

// Shapes of GET /agents (backend/api/agent_schemas.py).

export interface AgentFact {
  label: string;
  value: string;
}

export interface AgentInfo {
  number: number;
  key: string;
  name: string;
  purpose: string;
  kind: string;
  influence: string;
  status: string;
  detail: string;
  facts: AgentFact[];
}

export interface AgentsResponse {
  system_state: string;
  safe_mode: boolean;
  agents: AgentInfo[];
}

interface StatusInfo {
  label: string;
  dot: string;
  badge: string;
}

const STATUS_INFO: Record<string, StatusInfo> = {
  ok: {
    label: "Healthy",
    dot: "bg-emerald-500",
    badge: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  },
  degraded: {
    label: "Degraded",
    dot: "bg-amber-500",
    badge: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  },
  unavailable: {
    label: "Unavailable",
    dot: "bg-red-500",
    badge: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  },
  not_configured: {
    label: "Not configured",
    dot: "bg-zinc-400",
    badge: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  },
};

const UNKNOWN_STATUS: StatusInfo = {
  label: "Unknown",
  dot: "bg-zinc-400",
  badge: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
};

export function statusInfo(status: string): StatusInfo {
  return STATUS_INFO[status] ?? UNKNOWN_STATUS;
}

export function kindLabel(kind: string): string {
  if (kind === "rule_based") return "Rule-based";
  if (kind === "ai_advisory") return "AI, advisory only";
  return kind;
}

export function getAgents(token: string): Promise<AgentsResponse> {
  return apiRequest<AgentsResponse>("/agents", { token });
}