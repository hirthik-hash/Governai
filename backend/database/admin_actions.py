# backend/database/admin_actions.py

"""
The log of what administrators change (Phase 9).

add_action() writes one row in the SAME session as the change it describes, so the change and its record
commit together or not at all. Never open a second session while one is writing (the in-memory test database
shares one connection, and the second session's close would roll the first one back).
"""

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from database.models import AdminActionModel


@dataclass(frozen=True)
class AdminAction:
    id: int
    timestamp: str
    actor_user_id: str
    action: str
    target_type: str
    target_id: str
    details: dict


def add_action(
    session: Session, actor_user_id: str, action: str, target_type: str, target_id: str, details: Optional[dict] = None,
) -> None:
    session.add(AdminActionModel(
        timestamp=datetime.now(timezone.utc).isoformat(),
        actor_user_id=actor_user_id,
        action=action,
        target_type=target_type,
        target_id=target_id,
        details=dict(details or {}),
    ))
    session.flush()


def list_actions(
    session_factory: sessionmaker, limit: int = 100, offset: int = 0, target_id: Optional[str] = None,
) -> tuple[list[AdminAction], int]:
    """Newest first, and the total number that match (not just this page)."""
    session = session_factory()
    try:
        rows_query = select(AdminActionModel)
        count_query = select(func.count()).select_from(AdminActionModel)
        if target_id:
            rows_query = rows_query.where(AdminActionModel.target_id == target_id)
            count_query = count_query.where(AdminActionModel.target_id == target_id)
        rows = session.scalars(rows_query.order_by(AdminActionModel.id.desc()).limit(limit).offset(offset)).all()
        total = session.scalar(count_query) or 0
        actions = [
            AdminAction(
                id=row.id, timestamp=row.timestamp, actor_user_id=row.actor_user_id, action=row.action,
                target_type=row.target_type, target_id=row.target_id, details=dict(row.details or {}),
            )
            for row in rows
        ]
        return actions, total
    finally:
        session.close()