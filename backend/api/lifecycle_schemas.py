# backend/api/lifecycle_schemas.py

"""Response models for the request lifecycle list (Day 115)."""

from typing import Optional

from pydantic import BaseModel


class LifecycleItem(BaseModel):
    request_id: str
    user_id: Optional[str] = None
    resource_id: Optional[str] = None
    started_at: str
    updated_at: str
    steps: int
    current_state: Optional[str] = None
    stage: str
    finished: bool
    pending: bool
    final_decision: Optional[str] = None


class LifecycleResponse(BaseModel):
    total: int
    count: int
    stage_counts: dict[str, int]
    items: list[LifecycleItem]