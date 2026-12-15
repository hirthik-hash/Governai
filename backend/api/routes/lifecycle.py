# backend/api/routes/lifecycle.py

"""
Read-only request lifecycle list (Day 115), for the Workflow Lifecycle page.

  GET /requests/lifecycle   every request the caller may see, newest activity
                            first, each with where it stands now. An admin sees
                            all requests; everyone else sees only their own.

Phase 7: the list is read from an in-memory LifecycleIndex (core/lifecycle_index.py), filled from
the decision log once when the app is built and then kept current by the decision logger. Before
this the route re-read the whole log on every call, which cost about a third of a millisecond per
ledger record per call (1.1 s at 3,300 records; see docs/performance.md).

A request that only asked for clarification, or failed before the workflow began, never reaches the
log and does not appear. Nothing here can change a decision. This is a plain `def` route.
"""

from typing import Optional

from fastapi import APIRouter, Depends, Query, Request

from api.dependencies import get_current_principal, get_pipeline
from api.lifecycle_schemas import LifecycleItem, LifecycleResponse
from auth.service import Principal
from core.decision_logger import LogEntry
from core.lifecycle_index import LifecycleIndex
from core.orchestrator import RequestPipeline
from database.repositories import DecisionLogRepository
from fsm.states import TERMINAL_REQUEST_STATES

router = APIRouter(tags=["governance"])

STAGES = ("in_progress", "awaiting_approval", "granted", "denied", "blocked")
MAX_LIMIT = 500
_TERMINAL_VALUES = {state.value for state in TERMINAL_REQUEST_STATES}


def _load_entries(session_factory, pipeline: RequestPipeline) -> list[LogEntry]:
    """The whole decision log: from the database when the app has one (it survives restarts), else from memory."""
    if session_factory is not None:
        session = session_factory()
        try:
            return DecisionLogRepository(session).all()
        finally:
            session.close()
    return pipeline.decision_logger.all_entries()


def build_lifecycle_index(pipeline: RequestPipeline, session_factory) -> Optional[LifecycleIndex]:
    """
    Fills a LifecycleIndex from the existing log and subscribes it to new entries. Call it while the
    app is being built, before any request is served. Returns None if the pipeline's decision logger
    cannot notify listeners; the route then builds an index for each call instead (correct, but slow).
    """
    decision_logger = pipeline.decision_logger
    if not hasattr(decision_logger, "add_listener"):
        return None
    index = LifecycleIndex()
    index.load(_load_entries(session_factory, pipeline))
    decision_logger.add_listener(index.apply)
    return index


def _stage(pending: bool, current_state: Optional[str], blocked: bool) -> str:
    if pending:
        return "awaiting_approval"
    if current_state == "closed":
        return "granted"
    if current_state == "denied_final":
        return "denied"
    if blocked:
        return "blocked"
    return "in_progress"


@router.get("/requests/lifecycle", response_model=LifecycleResponse)
def list_request_lifecycle(
    request: Request,
    limit: int = Query(100, ge=1, le=MAX_LIMIT),
    principal: Principal = Depends(get_current_principal),
    pipeline: RequestPipeline = Depends(get_pipeline),
):
    index = getattr(request.app.state, "lifecycle_index", None)
    if index is None:
        index = LifecycleIndex()
        index.load(_load_entries(getattr(request.app.state, "session_factory", None), pipeline))

    records_by_request: dict[str, list] = {}
    for record in pipeline.audit_records:
        records_by_request.setdefault(record.request_id, []).append(record)

    stage_counts = {stage: 0 for stage in STAGES}
    visible = []
    for view in index.views():
        records = records_by_request.get(view.request_id, [])
        if not principal.is_admin and (set(view.owners) | {r.user_id for r in records}) != {principal.user.id}:
            continue
        pending = pipeline.has_pending_request(view.request_id)
        stage = _stage(pending, view.current_state, view.blocked)
        stage_counts[stage] += 1
        visible.append((view, records, pending, stage))

    visible.sort(key=lambda row: row[0].last_seq, reverse=True)   # newest activity first

    items = []
    for view, records, pending, stage in visible[:limit]:
        items.append(LifecycleItem(
            request_id=view.request_id,
            user_id=view.user_id or (records[0].user_id if records else None),
            resource_id=view.resource_id or (records[-1].resource_id if records else None),
            started_at=view.started_at,
            updated_at=view.updated_at,
            steps=view.steps,
            current_state=view.current_state,
            stage=stage,
            finished=view.current_state in _TERMINAL_VALUES,
            pending=pending,
            final_decision=records[-1].final_decision if records else None,
        ))
    return LifecycleResponse(total=len(visible), count=len(items), stage_counts=stage_counts, items=items)