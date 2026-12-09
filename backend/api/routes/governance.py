# backend/api/routes/governance.py

"""
Read-only governance views (Day 112), for the console and FSM visualizer.

  GET /fsm/definition                  the rulebook of both FSMs, read straight
                                       from fsm.transitions, so a diagram built
                                       from it can never drift from the real
                                       rules. Any authenticated user.
  GET /requests/{request_id}/timeline  one request's real path through
                                       GovernanceFSM, from the decision log.
                                       The request's owner, or an admin.

Nothing here can change a decision: no FSM or pipeline method that moves state
is called. These are plain `def` routes because the timeline may read the
database, which should not run on the event loop.

The timeline deliberately omits each log entry's context snapshot: it holds
the risk inputs of the decision, which are not for every reader.
"""

from enum import Enum
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request

from api.dependencies import get_current_principal, get_pipeline
from api.fsm_schemas import (
    FsmDefinition,
    FsmDefinitionResponse,
    FsmStateOut,
    FsmTransitionOut,
    TimelineResponse,
    TimelineStep,
)
from auth.service import Principal
from core.decision_logger import LogEntry, LogEntryType
from core.orchestrator import RequestPipeline
from database.repositories import DecisionLogRepository
from fsm.states import TERMINAL_REQUEST_STATES, RequestState, SystemState
from fsm.transitions import SYSTEM_TRANSITIONS, TRANSITIONS

router = APIRouter(tags=["governance"])

_TERMINAL_VALUES = {state.value for state in TERMINAL_REQUEST_STATES}


def _definition(name: str, state_enum: type[Enum], transitions: list, initial: Enum, terminal: set) -> FsmDefinition:
    return FsmDefinition(
        name=name,
        initial_state=initial.value,
        states=[FsmStateOut(id=s.value, name=s.name, terminal=s in terminal) for s in state_enum],
        transitions=[
            FsmTransitionOut(
                from_state=t.from_state.value,
                to_state=t.to_state.value,
                condition=getattr(t.condition, "__name__", "condition"),
                description=t.description,
            )
            for t in transitions
        ],
    )


def _log_entries(request: Request, pipeline: RequestPipeline, request_id: str) -> list[LogEntry]:
    """
    The database log when the app has one (it survives restarts); otherwise
    the pipeline's in-memory log.
    """
    factory = getattr(request.app.state, "session_factory", None)
    if factory is not None:
        session = factory()
        try:
            return DecisionLogRepository(session).for_request(request_id)
        finally:
            session.close()
    return pipeline.decision_logger.entries_for_request(request_id)


def _owners(entries: list[LogEntry], records: list) -> set[str]:
    """
    Who the request belongs to. A request still waiting for approval has no
    audit record yet, so the user id also comes from the log's own snapshots.
    """
    owners = {r.user_id for r in records}
    for entry in entries:
        user_id = entry.context_snapshot.get("user_id")
        if isinstance(user_id, str) and user_id:
            owners.add(user_id)
    return owners


@router.get(
    "/fsm/definition",
    response_model=FsmDefinitionResponse,
    dependencies=[Depends(get_current_principal)],
)
def get_fsm_definition():
    return FsmDefinitionResponse(
        governance=_definition("GovernanceFSM", RequestState, TRANSITIONS, RequestState.IDLE, TERMINAL_REQUEST_STATES),
        recovery=_definition("RecoveryFSM", SystemState, SYSTEM_TRANSITIONS, SystemState.SYSTEM_NORMAL, set()),
    )


@router.get("/requests/{request_id}/timeline", response_model=TimelineResponse)
def get_request_timeline(
    request_id: str,
    request: Request,
    principal: Principal = Depends(get_current_principal),
    pipeline: RequestPipeline = Depends(get_pipeline),
):
    """
    A request that is not yours gets the same 404 as one that does not exist,
    so request ids are not revealed.
    """
    entries = _log_entries(request, pipeline, request_id)
    records = [r for r in pipeline.audit_records if r.request_id == request_id]
    allowed = principal.is_admin or _owners(entries, records) == {principal.user.id}
    if not entries or not allowed:
        raise HTTPException(status_code=404, detail=f"No timeline found for request {request_id}")

    steps = [
        TimelineStep(
            sequence=index,
            entry_type=entry.entry_type.value,
            timestamp=entry.timestamp,
            from_state=entry.from_state or None,
            to_state=entry.to_state or None,
            description=entry.description,
        )
        for index, entry in enumerate(entries, start=1)
    ]
    moves = [e for e in entries if e.entry_type == LogEntryType.REQUEST_TRANSITION]
    current_state: Optional[str] = moves[-1].to_state if moves else None

    return TimelineResponse(
        request_id=request_id,
        steps=steps,
        current_state=current_state,
        finished=current_state in _TERMINAL_VALUES,
        pending=pipeline.has_pending_request(request_id),
        final_decision=records[-1].final_decision if records else None,
    )