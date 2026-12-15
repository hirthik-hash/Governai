# backend/core/lifecycle_index.py

"""
An in-memory summary of every request in the decision log (Phase 7).

The request lifecycle list used to re-read the whole decision log on every call, at a cost that grew
with the log (1.1 s at 3,300 ledger records) even though it returns only 100 requests. This index is
filled from the log once, when the app starts, and then kept current by the decision logger, which
calls apply() for every entry it records. Reading it costs a pass over the requests, not over the log.

Like the event hub and the in-memory trackers, it lives inside ONE process.
"""

import threading
from dataclasses import dataclass, field
from typing import Iterable, Optional

from core.decision_logger import LogEntry, LogEntryType


@dataclass
class _Track:
    request_id: str
    started_at: str
    updated_at: str
    steps: int = 0
    current_state: Optional[str] = None
    blocked: bool = False
    user_id: Optional[str] = None
    resource_id: Optional[str] = None
    owners: set = field(default_factory=set)
    last_seq: int = 0


@dataclass(frozen=True)
class TrackView:
    """An immutable copy of one request's summary, safe to use outside the index's lock."""
    request_id: str
    started_at: str
    updated_at: str
    steps: int
    current_state: Optional[str]
    blocked: bool
    user_id: Optional[str]
    resource_id: Optional[str]
    owners: frozenset
    last_seq: int          # larger means more recent activity


class LifecycleIndex:

    def __init__(self):
        self._lock = threading.Lock()
        self._tracks: dict[str, _Track] = {}
        self._seq = 0

    def __len__(self) -> int:
        with self._lock:
            return len(self._tracks)

    def load(self, entries: Iterable[LogEntry]) -> None:
        """Replaces everything with the summary of these entries, in the order given."""
        with self._lock:
            self._tracks = {}
            self._seq = 0
            for entry in entries:
                self._apply_locked(entry)

    def apply(self, entry: LogEntry) -> None:
        with self._lock:
            self._apply_locked(entry)

    def _apply_locked(self, entry: LogEntry) -> None:
        if not entry.request_id:   # system transitions belong to no request
            return
        self._seq += 1
        track = self._tracks.get(entry.request_id)
        if track is None:
            track = _Track(request_id=entry.request_id, started_at=entry.timestamp, updated_at=entry.timestamp)
            self._tracks[entry.request_id] = track
        track.steps += 1
        track.updated_at = entry.timestamp
        track.last_seq = self._seq
        if entry.entry_type == LogEntryType.REQUEST_TRANSITION:
            track.current_state = entry.to_state
        elif entry.entry_type == LogEntryType.SAFE_MODE_BLOCK:
            track.blocked = True

        snapshot = entry.context_snapshot
        user_id = snapshot.get("user_id")
        if isinstance(user_id, str) and user_id:
            track.owners.add(user_id)
            if track.user_id is None:
                track.user_id = user_id
        if track.resource_id is None:
            for key in ("resolved_resource_id", "resource_id"):
                value = snapshot.get(key)
                if isinstance(value, str) and value:
                    track.resource_id = value
                    break

    def views(self) -> list[TrackView]:
        with self._lock:
            return [
                TrackView(
                    request_id=t.request_id, started_at=t.started_at, updated_at=t.updated_at, steps=t.steps,
                    current_state=t.current_state, blocked=t.blocked, user_id=t.user_id,
                    resource_id=t.resource_id, owners=frozenset(t.owners), last_seq=t.last_seq,
                )
                for t in self._tracks.values()
            ]