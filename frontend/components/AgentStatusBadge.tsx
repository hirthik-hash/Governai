import { statusInfo } from "@/lib/agents";

export function AgentStatusBadge({ status }: { status: string }) {
  const info = statusInfo(status);
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${info.badge}`}>{info.label}</span>;
}