# backend/api/agent_schemas.py

"""Response models for the agent roster and status (Day 117)."""

from pydantic import BaseModel


class AgentFact(BaseModel):
    label: str
    value: str


class AgentInfo(BaseModel):
    number: int
    key: str
    name: str
    purpose: str
    kind: str          # "rule_based" or "ai_advisory"
    influence: str     # what the agent may do to a decision
    status: str        # "ok", "degraded", "unavailable" or "not_configured"
    detail: str
    facts: list[AgentFact]


class AgentsResponse(BaseModel):
    system_state: str
    safe_mode: bool
    agents: list[AgentInfo]