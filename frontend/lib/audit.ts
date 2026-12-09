import { toneFor, type Tone } from "@/lib/format";
import type { LooseRecord } from "@/lib/types";

// Typed view of one audit record (backend/agents/audit_agent.py AuditRecord).
export interface AuditEntry {
  request_id: string;
  timestamp: string;
  user_id: string;
  resource_id: string;
  final_fsm_state: string;
  risk_score: number;
  risk_level: string;
  final_decision: string;
  approver_user_id: string;
  trail: string[];
}

export function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function toAudit(record: LooseRecord): AuditEntry | null {
  const requestId = asText(record.request_id);
  if (requestId === "") return null;
  const trail = Array.isArray(record.agent_reasoning_trail)
    ? record.agent_reasoning_trail.filter((line): line is string => typeof line === "string")
    : [];
  return {
    request_id: requestId,
    timestamp: asText(record.timestamp),
    user_id: asText(record.user_id),
    resource_id: asText(record.resource_id),
    final_fsm_state: asText(record.final_fsm_state),
    risk_score: typeof record.risk_score === "number" ? record.risk_score : 0,
    risk_level: asText(record.risk_level).toUpperCase(),
    final_decision: asText(record.final_decision).toUpperCase(),
    approver_user_id: asText(record.approver_user_id),
    trail,
  };
}

export function toAuditEntries(records: LooseRecord[]): AuditEntry[] {
  return records.flatMap((record) => {
    const entry = toAudit(record);
    return entry ? [entry] : [];
  });
}

// The security agent writes "... from triggered factors: a, b (raw weight 45/112) ..."
// into the reasoning trail; read the factor names back out of it.
const FACTOR_PATTERN = /triggered factors:\s*(.+?)\s*\(raw weight/;

export function triggeredFactors(entry: AuditEntry): string[] {
  for (const line of entry.trail) {
    const match = FACTOR_PATTERN.exec(line);
    if (match) {
      return match[1]
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name !== "");
    }
  }
  return [];
}

export const FACTOR_INFO: Record<string, string> = {
  classification_jump: "Clearance is two or more levels below what the resource needs",
  department_mismatch: "The resource belongs to a different department",
  unusual_hour: "Access requested outside normal hours",
  repeated_failures: "Several recent denials for the same user",
  rapid_succession: "Many requests from the same user in a short time",
  geographic_anomaly: "A location this user has not been seen at before",
};

const BAR: Record<Tone, string> = {
  good: "bg-emerald-500",
  bad: "bg-red-500",
  warn: "bg-amber-500",
  neutral: "bg-zinc-400",
};

/** Tailwind background class for a bar, coloured by the same rules as the badges. */
export function barClass(value: string): string {
  return BAR[toneFor(value)];
}