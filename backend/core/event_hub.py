# backend/core/event_hub.py

"""
In-process live-update hub (Phase 6).

The pipeline announces "this request changed" and the /ws endpoint hands the
announcement to every connected user who should see it. Deliberately small:

  - An Event is a HINT. It names a topic and a request id, never decision data.
    The client refetches through the normal REST routes, which enforce access.
  - The audience is decided here, when the event is published: the users named
    in user_ids, plus every admin unless admins=False. Nobody else receives it.
  - publish() is safe to call from any thread (routes run on the event loop or
    in the threadpool): delivery hops onto each connection's own loop.
  - A connection whose client falls behind gets one {"type": "resync"} message
    instead of a growing backlog, so a slow browser can never use unbounded memory.

This hub lives inside ONE process. Running several backend workers would need
the events relayed between them (for example through Redis pub/sub); until then
run a single worker, as the rest of the app already assumes.
"""

import asyncio
import threading
from dataclasses import dataclass
from typing import Optional

DEFAULT_QUEUE_SIZE = 100


@dataclass(frozen=True)
class Event:
    topic: str                         # "requests" or "system"
    action: str                        # "submitted", "resolved", "changed"
    request_id: Optional[str] = None
    user_ids: frozenset = frozenset()  # users who should hear about it
    admins: bool = True                # and every admin, unless False

    def payload(self) -> dict:
        return {"type": "event", "topic": self.topic, "action": self.action, "request_id": self.request_id}


class Connection:
    """One signed-in WebSocket client, bound to the event loop that serves it."""

    def __init__(self, user_id: str, is_admin: bool, loop: asyncio.AbstractEventLoop, queue: asyncio.Queue):
        self.user_id = user_id
        self.is_admin = is_admin   # refreshed by the endpoint's heartbeat, so a role change takes effect
        self.loop = loop
        self.queue = queue

    def wants(self, event: Event) -> bool:
        return (event.admins and self.is_admin) or self.user_id in event.user_ids

    def _put(self, message: dict) -> None:
        try:
            self.queue.put_nowait(message)
        except asyncio.QueueFull:
            # The client fell behind: drop the backlog and tell it to refetch everything.
            while not self.queue.empty():
                self.queue.get_nowait()
            self.queue.put_nowait({"type": "resync"})

    def deliver(self, message: dict) -> bool:
        """Returns False when the connection's loop is gone (the client has left)."""
        try:
            self.loop.call_soon_threadsafe(self._put, message)
        except RuntimeError:
            return False
        return True


class EventHub:

    def __init__(self, queue_size: int = DEFAULT_QUEUE_SIZE):
        self._queue_size = queue_size
        self._connections: set[Connection] = set()
        self._lock = threading.Lock()

    def register(self, user_id: str, is_admin: bool) -> Connection:
        """Call from inside the event loop that will serve the connection."""
        connection = Connection(
            user_id, is_admin, asyncio.get_running_loop(), asyncio.Queue(maxsize=self._queue_size)
        )
        with self._lock:
            self._connections.add(connection)
        return connection

    def unregister(self, connection: Connection) -> None:
        with self._lock:
            self._connections.discard(connection)

    def connection_count(self) -> int:
        with self._lock:
            return len(self._connections)

    def publish(self, event: Event) -> int:
        """Sends the event to everyone it is meant for. Returns how many connections it reached."""
        with self._lock:
            targets = [c for c in self._connections if c.wants(event)]
        message = event.payload()
        delivered = 0
        for connection in targets:
            if connection.deliver(message):
                delivered += 1
            else:
                self.unregister(connection)
        return delivered