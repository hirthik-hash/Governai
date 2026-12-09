import { apiRequest } from "@/lib/api";
import type { FsmDefinitions, RequestTimeline } from "@/lib/fsm";

export function getFsmDefinition(token: string): Promise<FsmDefinitions> {
  return apiRequest<FsmDefinitions>("/fsm/definition", { token });
}

export function getTimeline(token: string, requestId: string): Promise<RequestTimeline> {
  return apiRequest<RequestTimeline>(`/requests/${encodeURIComponent(requestId)}/timeline`, { token });
}