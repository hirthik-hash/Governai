import { asText } from "@/lib/audit";
import type { LooseRecord } from "@/lib/types";

// Typed view of one pending escalation (backend/agents/escalation_agent.py NotificationRecord).
export interface PendingItem {
  request_id: string;
  approver_user_id: string;
  approver_name: string;
  requester_user_id: string;
  requester_name: string;
  resource_summary: string;
  sent_at: string;
  timeout_seconds: number;
  record: LooseRecord;
}

export function toPending(record: LooseRecord): PendingItem | null {
  const requestId = asText(record.request_id);
  if (requestId === "") return null;
  return {
    request_id: requestId,
    approver_user_id: asText(record.approver_user_id),
    approver_name: asText(record.approver_name),
    requester_user_id: asText(record.requester_user_id),
    requester_name: asText(record.requester_name),
    resource_summary: asText(record.resource_summary),
    sent_at: asText(record.sent_at),
    timeout_seconds: typeof record.timeout_seconds === "number" ? record.timeout_seconds : 0,
    record,
  };
}

/** When the approval window closes, in milliseconds since 1970, or null if unknown. */
export function deadlineMs(item: PendingItem): number | null {
  const sent = Date.parse(item.sent_at);
  if (Number.isNaN(sent) || item.timeout_seconds <= 0) return null;
  return sent + item.timeout_seconds * 1000;
}

export function formatRemaining(ms: number): string {
  if (ms <= 0) return "Timed out";
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours} h ${minutes} min left`;
  if (minutes > 0) return `${minutes} min ${seconds} s left`;
  return `${seconds} s left`;
}