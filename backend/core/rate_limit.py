# backend/core/rate_limit.py

"""
Rate limiting (Phase 7): the counters behind sign-in lockout and the per-user allowances on
expensive routes.

A "key" names what is being counted, for example "login:pair:203.0.113.5:user-001". hit() adds
one to the key's counter, starting a fixed window on the first hit; the counter disappears when
the window ends. Two interchangeable stores:

  InMemoryRateLimiter  one process only, with an injectable clock (the project convention),
                       so tests never sleep.
  RedisRateLimiter     shared between workers and surviving a restart. What the app uses.

Fixed windows are deliberately simple: a client can fit up to twice the allowance across a window
boundary, which is fine for slowing password guessing and runaway scripts. Counting is by client
address as the server sees it, so behind a reverse proxy every client looks like the proxy until
trusted forwarding headers are configured (a deployment task, see docs/security.md).
"""

import math
import threading
import time
from dataclasses import dataclass
from typing import Callable, Optional, Protocol

_PURGE_THRESHOLD = 10000


class RateLimiter(Protocol):

    def hit(self, key: str, window_seconds: int) -> int: ...

    def count(self, key: str) -> int: ...

    def reset(self, key: str) -> None: ...

    def retry_after(self, key: str) -> int: ...


@dataclass(frozen=True)
class RateLimitConfig:
    window_seconds: int = 900
    login_failures: int = 5
    login_ip_failures: int = 30
    ai_per_minute: int = 20
    submit_per_minute: int = 60

    @classmethod
    def from_settings(cls, settings) -> "RateLimitConfig":
        return cls(
            window_seconds=settings.rate_limit_window_seconds,
            login_failures=settings.rate_limit_login_failures,
            login_ip_failures=settings.rate_limit_login_ip_failures,
            ai_per_minute=settings.rate_limit_ai_per_minute,
            submit_per_minute=settings.rate_limit_submit_per_minute,
        )


class InMemoryRateLimiter:

    def __init__(self, now_fn: Optional[Callable[[], float]] = None):
        self._now = now_fn or time.monotonic
        self._entries: dict[str, tuple[int, float]] = {}   # key -> (hits, the moment its window ends)
        self._lock = threading.Lock()

    def _live(self, key: str) -> Optional[tuple[int, float]]:
        entry = self._entries.get(key)
        if entry is None:
            return None
        if entry[1] <= self._now():
            del self._entries[key]
            return None
        return entry

    def _purge(self) -> None:
        now = self._now()
        for key in [k for k, (_, ends) in self._entries.items() if ends <= now]:
            del self._entries[key]

    def hit(self, key: str, window_seconds: int) -> int:
        with self._lock:
            if len(self._entries) > _PURGE_THRESHOLD:
                self._purge()
            entry = self._live(key)
            if entry is None:
                entry = (0, self._now() + window_seconds)
            entry = (entry[0] + 1, entry[1])   # a later hit never moves the end of the window
            self._entries[key] = entry
            return entry[0]

    def count(self, key: str) -> int:
        with self._lock:
            entry = self._live(key)
            return entry[0] if entry is not None else 0

    def reset(self, key: str) -> None:
        with self._lock:
            self._entries.pop(key, None)

    def retry_after(self, key: str) -> int:
        with self._lock:
            entry = self._live(key)
            if entry is None:
                return 1
            return max(1, math.ceil(entry[1] - self._now()))


class RedisRateLimiter:

    def __init__(self, redis_client, prefix: str = "governai:rl:"):
        self._redis = redis_client
        self._prefix = prefix

    def hit(self, key: str, window_seconds: int) -> int:
        full_key = self._prefix + key
        # SET NX EX starts the window only if the key is new; INCR then counts. Both run in one
        # transaction, so a crash cannot leave a counter without an expiry.
        pipe = self._redis.pipeline()
        pipe.set(full_key, 0, ex=window_seconds, nx=True)
        pipe.incr(full_key)
        return int(pipe.execute()[1])

    def count(self, key: str) -> int:
        value = self._redis.get(self._prefix + key)
        return int(value) if value else 0

    def reset(self, key: str) -> None:
        self._redis.delete(self._prefix + key)

    def retry_after(self, key: str) -> int:
        ttl = self._redis.ttl(self._prefix + key)
        return max(1, int(ttl)) if ttl and ttl > 0 else 1