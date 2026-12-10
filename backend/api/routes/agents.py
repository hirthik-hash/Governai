# backend/api/routes/agents.py

"""
Read-only agent roster and live status (Day 117), for the Agent Monitoring page.

  GET /agents   the seven agents: what each is for, whether it can influence a
                decision, and what can honestly be said about it right now.
                Admin only.

What "status" means here, so nothing is overstated:
  - Agents 1-5 are rule-based and keep no run history, so their status is the
    same live check the health system uses: can the agent be constructed?
  - The Failure Recovery agent reports its health checks and the system state.
  - The Policy Intelligence agent reports whether its Ollama server is
    reachable and its model installed. That is deliberately NOT fed into the
    system-health state machine: an AI outage must not mark the whole system
    degraded, because the AI never takes part in an access decision.

Nothing here changes any state. This is a plain `def` route because the AI
check makes an HTTP call and the library count reads the database.
"""

from fastapi import APIRouter, Depends, Request

from agents.audit_agent import AuditComplianceAgent
from agents.escalation_agent import EscalationAgent
from agents.recovery_agent import FailureRecoveryAgent
from agents.request_agent import RequestUnderstandingAgent
from agents.security_agent import FACTOR_WEIGHTS, SecurityRiskAgent
from agents.validation_agent import BUSINESS_HOURS_END, BUSINESS_HOURS_START, AccessValidationAgent
from ai.ollama_client import OllamaError, OllamaModelNotFoundError
from api.agent_schemas import AgentFact, AgentInfo, AgentsResponse
from api.dependencies import get_pipeline, get_recovery_agent, require_admin
from core.config import settings
from core.orchestrator import RequestPipeline
from database.repositories import PolicyRepository

router = APIRouter(prefix="/agents", tags=["agents"], dependencies=[Depends(require_admin)])

RULE_BASED = "rule_based"
AI_ADVISORY = "ai_advisory"


def _fact(label: str, value) -> AgentFact:
    return AgentFact(label=label, value=str(value))


def _agent(number, key, name, purpose, kind, influence, status, detail, facts=None) -> AgentInfo:
    return AgentInfo(
        number=number, key=key, name=name, purpose=purpose, kind=kind, influence=influence,
        status=status, detail=detail, facts=facts or [],
    )


def _constructs(agent_class) -> tuple[str, str]:
    """The same live check the health system uses for these agents."""
    try:
        agent_class()
    except Exception as error:   # a monitor reports any failure instead of raising it
        return "unavailable", f"Could not be started ({type(error).__name__})."
    return "ok", "Starts correctly."


def _recovery_entry(recovery_agent: FailureRecoveryAgent, pipeline: RequestPipeline) -> AgentInfo:
    results = recovery_agent.process({}).data["check_results"]
    failing = [r.check_name for r in results if not r.healthy]
    fsm = pipeline.recovery_fsm
    safe_mode = fsm.is_safe_mode()

    if safe_mode:
        status, detail = "degraded", "Safe mode is on: new grants are blocked until the system recovers."
    elif failing:
        status, detail = "degraded", f"{len(failing)} of {len(results)} health checks failing: {', '.join(failing)}."
    else:
        status, detail = "ok", f"All {len(results)} health checks pass."

    return _agent(
        6, "failure_recovery", "Failure Recovery",
        "Runs the health checks and drives the system-health state machine, including safe mode.",
        RULE_BASED, "Drives system health", status, detail,
        [
            _fact("System state", fsm.state.value),
            _fact("Safe mode", "on" if safe_mode else "off"),
            _fact("Checks passing", f"{len(results) - len(failing)} of {len(results)}"),
            _fact("Failing checks", ", ".join(failing) if failing else "none"),
        ],
    )


def _library_facts(request: Request) -> list[AgentFact]:
    factory = getattr(request.app.state, "session_factory", None)
    if factory is None:
        return []
    try:
        session = factory()
        try:
            documents = PolicyRepository(session).list_documents()
        finally:
            session.close()
    except Exception:   # a monitor reports a failure instead of raising it
        return [_fact("Policy library", "could not be read")]
    return [_fact("Policy documents", len(documents)), _fact("Passages", sum(d.chunk_count for d in documents))]


def _policy_status(request: Request) -> tuple[str, str, list[AgentFact]]:
    agent = getattr(request.app.state, "policy_agent", None)
    if agent is None:
        return "not_configured", "No policy agent is configured for this app.", []

    client = getattr(agent, "ollama_client", None)
    model = getattr(client, "model", None)
    facts: list[AgentFact] = []
    if model:
        facts.append(_fact("Model", model))

    try:
        reachable = bool(client.is_available())
    except Exception:   # any failure to ask means it is not reachable
        reachable = False
    facts.append(_fact("Ollama server", "reachable" if reachable else "not reachable"))
    facts.extend(_library_facts(request))

    if not reachable:
        return (
            "unavailable",
            "The AI model server cannot be reached. Policy Q&A, conflict checks and explanations are "
            "unavailable. Access decisions are not affected.",
            facts,
        )
    try:
        client.ensure_model_available()
    except OllamaModelNotFoundError:
        name = model or "the configured model"
        return "degraded", f"The server is running but {name} is not installed. Install it with: ollama pull {name}", facts
    except OllamaError:
        return "degraded", "The server is running but its model list could not be read.", facts
    return "ok", "The AI model server is reachable and the model is installed. Advisory only.", facts


@router.get("", response_model=AgentsResponse)
def get_agents(
    request: Request,
    pipeline: RequestPipeline = Depends(get_pipeline),
    recovery_agent: FailureRecoveryAgent = Depends(get_recovery_agent),
):
    agents: list[AgentInfo] = []

    status, detail = _constructs(RequestUnderstandingAgent)
    agents.append(_agent(
        1, "request_understanding", "Request Understanding",
        "Resolves what was asked for and classifies it. Asks for clarification when several resources match.",
        RULE_BASED, "Feeds the FSM", status, detail,
    ))

    status, detail = _constructs(AccessValidationAgent)
    agents.append(_agent(
        2, "access_validation", "Access Validation",
        "Checks the session, applies role overrides, and flags after-hours access to sensitive resources.",
        RULE_BASED, "Feeds the FSM", status, detail,
        [_fact("Business hours", f"{BUSINESS_HOURS_START:%H:%M}-{BUSINESS_HOURS_END:%H:%M}, Monday to Friday")],
    ))

    status, detail = _constructs(SecurityRiskAgent)
    agents.append(_agent(
        3, "security_risk", "Security & Risk",
        "Scores risk from weighted behavioural factors. The FSM acts on the score.",
        RULE_BASED, "Feeds the FSM", status, detail,
        [
            _fact("Risk factors", len(FACTOR_WEIGHTS)),
            _fact("Escalates at risk score", settings.escalation_risk_threshold),
            _fact("Hard denial at risk score", settings.hard_denial_risk_threshold),
        ],
    ))

    status, detail = _constructs(EscalationAgent)
    agents.append(_agent(
        4, "escalation", "Escalation",
        "Finds the right approver, starts the approval timeout, and records the human decision.",
        RULE_BASED, "Feeds the FSM", status, detail,
        [
            _fact("Waiting for a decision", len(pipeline.list_pending_notifications())),
            _fact("Approval window", f"{pipeline.escalation_agent.timeout_tracker.default_timeout_seconds} seconds"),
        ],
    ))

    status, detail = _constructs(AuditComplianceAgent)
    agents.append(_agent(
        5, "audit_compliance", "Audit & Compliance",
        "Compiles the compliance record of each decision. It records and never decides.",
        RULE_BASED, "Records only", status, detail,
        [_fact("Records in the ledger", len(pipeline.audit_records))],
    ))

    agents.append(_recovery_entry(recovery_agent, pipeline))

    status, detail, facts = _policy_status(request)
    agents.append(_agent(
        7, "policy_intelligence", "Policy Intelligence",
        "Answers policy questions and explains decisions using a local AI model. It never touches a decision.",
        AI_ADVISORY, "Advisory only", status, detail, facts,
    ))

    return AgentsResponse(
        system_state=pipeline.recovery_fsm.state.value,
        safe_mode=pipeline.recovery_fsm.is_safe_mode(),
        agents=agents,
    )