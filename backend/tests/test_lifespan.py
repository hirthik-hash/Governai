# backend/tests/test_lifespan.py

"""Phase 7: steps that run when the app stops (releasing the database pool and the Redis connection)."""

from fastapi.testclient import TestClient

from api.app import create_app
from tests.api_harness import ApiHarness


def build(steps):
    harness = ApiHarness()
    return create_app(pipeline=harness.pipeline, auth_service=harness.auth, on_shutdown=steps)


def test_the_shutdown_steps_run_in_order_when_the_app_stops():
    calls = []
    app = build([lambda: calls.append("first"), lambda: calls.append("second")])

    with TestClient(app) as client:
        client.get("/healthz")
        assert calls == []

    assert calls == ["first", "second"]


def test_a_failing_step_does_not_stop_the_others():
    calls = []

    def failing():
        raise RuntimeError("could not close")

    app = build([failing, lambda: calls.append("still ran")])

    with TestClient(app):
        pass

    assert calls == ["still ran"]


def test_nothing_runs_if_the_app_never_started():
    calls = []

    build([lambda: calls.append("ran")])

    assert calls == []