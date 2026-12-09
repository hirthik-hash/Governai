# backend/api/routes/lifecycle.py

"""
Read-only request lifecycle list (Day 115), for the Workflow Lifecycle page.

  GET /requests/lifecycle   every request the caller may see, newest activity
                            first, each with where it stands now. An admin sees
                            all requests; everyone else sees only their own.

Built from the decision log (the same source as the per-request timeline), so
it covers every request that entered the workflow. A request that only asked
for clarification, or failed before the workflow began, never reaches the log
and does not appear. Nothing here can change a decision. This is a plain `def`
route because it may read the database.

The whole log is read on each call and grouped in memory: fine at this
project's scale. A SQL GROUP BY would replace it if the log ever grows large.
"""

from typing import Optional

from fastapi import APIRouter, Depends, Query, Request

from api.dependencies import get_current_principal, get_pipeline
from api.lifecycle_schemas import LifecycleItem, LifecycleResponse
from api.routes.governance import _owners
from auth.service import Principal
from core.decision_logger import LogEntry, LogEntryType
from core.orchestrator import RequestPipeline
from database.repositories import DecisionLogRepository
from fsm.states import TERMINAL_REQUEST_STATES

router = APIRouter(tags=["governance"])

STAGES = ("in_progress", "awaiting_approval", "granted", "denied", "blocked")
MAX_LIMIT = 500
_TERMINAL_VALUES = {state.value for state in TERMINAL_REQUEST_STATES}


def _all_entries(request: Request, pipeline: RequestPipeline) -> list[LogEntry]:
    """The database log when the app has one (it survives restarts); otherwise the in-memory log."""
    factory = getattr(request.app.state, "session_factory", None)
    if factory is not None:
        session = factory()
        try:
            return DecisionLogRepository(session).all()
        finally:
            session.close()
    return pipeline.decision_logger.all_entries()


def _first_text(entries: list[LogEntry], *keys: str) -> Optional[str]:
    for entry in entries:
        for key in keys:
            value = entry.context_snapshot.get(key)
            if isinstance(value, str) and value:
                return value
    return None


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
    entries = _all_entries(request, pipeline)

    groups: dict[str, list[tuple[int, LogEntry]]] = {}
    for index, entry in enumerate(entries):
        if entry.request_id:   # system transitions belong to no request
            groups.setdefault(entry.request_id, []).append((index, entry))

    records_by_request: dict[str, list] = {}
    for record in pipeline.audit_records:
        records_by_request.setdefault(record.request_id, []).append(record)

    ranked: list[tuple[int, LifecycleItem]] = []
    for request_id, indexed in groups.items():
        group = [entry for _, entry in indexed]
        records = records_by_request.get(request_id, [])
        if not (principal.is_admin or _owners(group, records) == {principal.user.id}):
            continue

        moves = [e for e in group if e.entry_type == LogEntryType.REQUEST_TRANSITION]
        current_state: Optional[str] = moves[-1].to_state if moves else None
        pending = pipeline.has_pending_request(request_id)
        blocked = any(e.entry_type == LogEntryType.SAFE_MODE_BLOCK for e in group)

        item = LifecycleItem(
            request_id=request_id,
            user_id=_first_text(group, "user_id") or (records[0].user_id if records else None),
            resource_id=_first_text(group, "resolved_resource_id", "resource_id")
            or (records[-1].resource_id if records else None),
            started_at=group[0].timestamp,
            updated_at=group[-1].timestamp,
            steps=len(group),
            current_state=current_state,
            stage=_stage(pending, current_state, blocked),
            finished=current_state in _TERMINAL_VALUES,
            pending=pending,
            final_decision=records[-1].final_decision if records else None,
        )
        # Rank by the position of the request's last log entry: newest activity first.
        ranked.append((indexed[-1][0], item))

    ranked.sort(key=lambda pair: pair[0], reverse=True)
    items = [item for _, item in ranked]
    stage_counts = {stage: 0 for stage in STAGES}
    for item in items:
        stage_counts[item.stage] += 1

    shown = items[:limit]
    return LifecycleResponse(total=len(items), count=len(shown), stage_counts=stage_counts, items=shown)