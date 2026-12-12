# backend/api/rate_limits.py

"""
The HTTP side of rate limiting (Phase 7).

  LoginGuard        counts FAILED sign-ins per (client address, user id) and per client address.
                    Successful sign-ins are never counted, and clear the per-user counter, so a
                    person who mistypes once is not slowed down. A blocked client gets 429 before
                    any password hashing happens.
  limit_per_user    a route dependency giving each signed-in user a per-minute allowance, for
                    routes that cost real time (AI answers, the whole decision pipeline).

If the limiter is not configured, or its store is unreachable, requests go through and the
problem is logged: a Redis outage must not lock everyone out of their own system.
"""

from fastapi import Depends, HTTPException, Request

from api.dependencies import get_current_principal
from auth.service import Principal
from core.app_logger import get_logger
from core.rate_limit import RateLimitConfig

logger = get_logger("api.rate_limits")


def _client_address(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _retry_after(limiter, key: str) -> int:
    try:
        return max(1, int(limiter.retry_after(key)))
    except Exception:   # a hint for the client, never a reason to fail
        return 60


class LoginGuard:

    def __init__(self, request: Request, user_id: str):
        self._limiter = getattr(request.app.state, "rate_limiter", None)
        self._config: RateLimitConfig = getattr(request.app.state, "rate_limit_config", None) or RateLimitConfig()
        address = _client_address(request)
        self._pair_key = f"login:pair:{address}:{user_id}"
        self._ip_key = f"login:ip:{address}"

    def check(self) -> None:
        """Raises 429 when this client has failed too often. Raises nothing else."""
        if self._limiter is None:
            return
        try:
            pair_blocked = self._limiter.count(self._pair_key) >= self._config.login_failures
            ip_blocked = self._limiter.count(self._ip_key) >= self._config.login_ip_failures
        except Exception:
            logger.warning("rate limiter unavailable; this sign-in attempt was not limited", exc_info=True)
            return
        if pair_blocked or ip_blocked:
            keys = ([self._pair_key] if pair_blocked else []) + ([self._ip_key] if ip_blocked else [])
            wait = max(_retry_after(self._limiter, key) for key in keys)
            raise HTTPException(
                status_code=429,
                detail="Too many failed sign-in attempts. Try again later.",
                headers={"Retry-After": str(wait)},
            )

    def record_failure(self) -> None:
        if self._limiter is None:
            return
        try:
            self._limiter.hit(self._pair_key, self._config.window_seconds)
            self._limiter.hit(self._ip_key, self._config.window_seconds)
        except Exception:
            logger.warning("rate limiter unavailable; a failed sign-in was not counted", exc_info=True)

    def record_success(self) -> None:
        if self._limiter is None:
            return
        try:
            self._limiter.reset(self._pair_key)
        except Exception:
            logger.warning("rate limiter unavailable; a sign-in counter was not cleared", exc_info=True)


def limit_per_user(bucket: str, limit_field: str):
    """
    A dependency allowing each signed-in user at most RateLimitConfig.<limit_field> calls per
    minute to the routes it is attached to. It authenticates first, so an anonymous caller gets
    401 and never uses up anybody's allowance.
    """

    def dependency(request: Request, principal: Principal = Depends(get_current_principal)) -> None:
        limiter = getattr(request.app.state, "rate_limiter", None)
        if limiter is None:
            return
        config = getattr(request.app.state, "rate_limit_config", None) or RateLimitConfig()
        limit = getattr(config, limit_field)
        key = f"{bucket}:{principal.user.id}"
        try:
            used = limiter.hit(key, 60)
        except Exception:
            logger.warning("rate limiter unavailable; a %s request was not limited", bucket, exc_info=True)
            return
        if used > limit:
            raise HTTPException(
                status_code=429,
                detail="Too many requests. Please slow down and try again shortly.",
                headers={"Retry-After": str(_retry_after(limiter, key))},
            )

    return dependency