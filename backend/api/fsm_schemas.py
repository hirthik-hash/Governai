# backend/api/fsm_schemas.py

"""
Response models for the read-only governance views (Day 112): the rulebook
of both FSMs, and one request's path through GovernanceFSM.
"""

from typing import Optional

from pydantic import BaseModel


class FsmStateOut(BaseModel):
    id: str
    name: str
    terminal: bool


class FsmTransitionOut(BaseModel):
    from_state: str
    to_state: str
    condition: str
    description: str


class FsmDefinition(BaseModel):
    name: str
    initial_state: str
    states: list[FsmStateOut]
    transitions: list[FsmTransitionOut]


class FsmDefinitionResponse(BaseModel):
    governance: FsmDefinition
    recovery: FsmDefinition


class TimelineStep(BaseModel):
    sequence: int
    entry_type: str
    timestamp: str
    from_state: Optional[str] = None
    to_state: Optional[str] = None
    description: str


class TimelineResponse(BaseModel):
    request_id: str
    steps: list[TimelineStep]
    current_state: Optional[str] = None
    finished: bool
    pending: bool
    final_decision: Optional[str] = None