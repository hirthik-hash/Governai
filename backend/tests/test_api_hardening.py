# backend/tests/test_api_hardening.py

"""
Phase 7: security headers, request size and field limits, the API docs switch, sign-in lockout,
and the per-user allowances on expensive routes.
"""

import pytest

from api.app import create_app
from core.rate_limit import InMemoryRateLimiter, RateLimitConfig
from fastapi.testclient import TestClient
from tests.api_harness import ADMIN_ID, PASSWORD, ApiHarness

GRANTED = {"resource_id": "resource-001"}


def limited_harness(**config):
    """An app with a limiter. Existing tests run without one, so they are never throttled."""
    harness = ApiHarness()
    harness.app.state.rate_limiter = InMemoryRateLimiter()
    harness.app.state.rate_limit_config = RateLimitConfig(**config)
    return harness


def sign_in(harness, user_id, password=PASSWORD):
    return harness.client.post("/auth/login", json={"user_id": user_id, "password": password})


class TestSecurityHeaders:

    def test_every_response_carries_them(self):
        response = ApiHarness().client.get("/healthz")

        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["x-frame-options"] == "DENY"
        assert response.headers["referrer-policy"] == "no-referrer"
        assert response.headers["cache-control"] == "no-store"

    def test_error_responses_carry_them_too(self):
        response = ApiHarness().client.get("/auth/me")

        assert response.status_code == 401
        assert response.headers["x-content-type-options"] == "nosniff"


class TestBodySize:

    def test_an_oversized_body_is_refused_with_413(self):
        response = ApiHarness().client.post(
            "/requests", content=b"x" * 2_000_000, headers={"content-type": "application/json"}
        )

        assert response.status_code == 413
        assert response.json() == {"detail": "Request body too large"}

    def test_the_upload_route_is_allowed_a_larger_body(self):
        response = ApiHarness().client.post(
            "/policy/documents", content=b"x" * 2_000_000, headers={"content-type": "application/octet-stream"}
        )

        assert response.status_code == 401   # past the size check, stopped by authentication


class TestApiDocs:

    def test_docs_are_served_by_default(self):
        client = ApiHarness().client

        assert client.get("/docs").status_code == 200
        assert client.get("/openapi.json").status_code == 200

    def test_docs_can_be_switched_off(self):
        harness = ApiHarness()
        client = TestClient(create_app(pipeline=harness.pipeline, auth_service=harness.auth, docs_enabled=False))

        for url in ("/docs", "/redoc", "/openapi.json"):
            assert client.get(url).status_code == 404


class TestFieldLimits:

    @pytest.mark.parametrize(
        "field,value",
        [("resource_name", "x" * 201), ("location", "x" * 101), ("urgency", "x" * 51), ("request_id", "bad id!")],
    )
    def test_oversized_or_malformed_fields_are_refused(self, field, value):
        admin = ApiHarness().as_user(ADMIN_ID)

        assert admin.post("/requests", json={**GRANTED, field: value}).status_code == 422

    def test_fields_at_their_limits_still_work(self):
        admin = ApiHarness().as_user(ADMIN_ID)

        response = admin.post(
            "/requests",
            json={**GRANTED, "request_id": "req-limits.ok:1_a", "location": "x" * 100, "urgency": "normal"},
        )

        assert response.status_code == 200


class TestLoginLimits:

    def test_a_client_is_blocked_after_too_many_failures_even_with_the_right_password(self):
        harness = limited_harness(login_failures=3)
        for _ in range(3):
            assert sign_in(harness, "user-001", "wrong-password").status_code == 401

        blocked = sign_in(harness, "user-001")

        assert blocked.status_code == 429
        assert int(blocked.headers["retry-after"]) >= 1
        assert "Too many" in blocked.json()["detail"]

    def test_other_users_are_not_affected(self):
        harness = limited_harness(login_failures=3)
        for _ in range(3):
            sign_in(harness, "user-001", "wrong-password")

        assert sign_in(harness, "user-002").status_code == 200

    def test_a_successful_sign_in_clears_the_count(self):
        harness = limited_harness(login_failures=3)
        for _ in range(2):
            assert sign_in(harness, "user-001", "wrong-password").status_code == 401
        assert sign_in(harness, "user-001").status_code == 200

        for _ in range(2):
            assert sign_in(harness, "user-001", "wrong-password").status_code == 401

        assert sign_in(harness, "user-001").status_code == 200

    def test_one_address_failing_across_many_users_is_blocked(self):
        harness = limited_harness(login_failures=100, login_ip_failures=3)
        for user_id in ("user-001", "user-002", "user-003"):
            assert sign_in(harness, user_id, "wrong-password").status_code == 401

        assert sign_in(harness, "user-004").status_code == 429

    def test_nothing_is_limited_when_no_limiter_is_configured(self):
        harness = ApiHarness()

        for _ in range(10):
            assert sign_in(harness, "user-001", "wrong-password").status_code == 401


class TestRouteLimits:

    def test_ai_routes_are_limited_per_user(self):
        harness = limited_harness(ai_per_minute=2)
        user = harness.as_user("user-001")

        codes = [user.post("/policy/ask", json={"question": "anything"}).status_code for _ in range(3)]

        assert codes == [503, 503, 429]   # 503: no policy agent in this app; the third never gets that far

    def test_submissions_are_limited_per_user(self):
        harness = limited_harness(submit_per_minute=2)
        requester = harness.as_user("user-003")

        codes = [
            requester.post("/requests", json={**GRANTED, "request_id": f"req-rl-{n}"}).status_code for n in range(3)
        ]

        assert 429 not in codes[:2]
        assert codes[2] == 429
        other = harness.as_user("user-001").post("/requests", json={**GRANTED, "request_id": "req-rl-other"})
        assert other.status_code != 429

    def test_anonymous_calls_never_use_up_anyones_allowance(self):
        harness = limited_harness(submit_per_minute=1)

        for _ in range(3):
            assert harness.client.post("/requests", json=GRANTED).status_code == 401

        signed_in = harness.as_user("user-001").post("/requests", json={**GRANTED, "request_id": "req-rl-anon"})
        assert signed_in.status_code != 429