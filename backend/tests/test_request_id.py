# backend/tests/test_request_id.py

"""Phase 7: X-Request-ID on every response, and the same id on every log line written for the request."""

import logging
import re

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.request_id_middleware import RequestIdMiddleware
from core import app_logger
from core.request_context import RequestIdFilter, request_id_var
from tests.api_harness import ApiHarness

GENERATED = re.compile(r"[0-9a-f]{32}")


def make_client():
    app = FastAPI()
    app.add_middleware(RequestIdMiddleware)

    @app.get("/async")
    async def seen_in_async_route():
        return {"id": request_id_var.get()}

    @app.get("/threaded")
    def seen_in_threaded_route():
        return {"id": request_id_var.get()}

    return TestClient(app)


def test_an_id_is_generated_when_the_caller_sends_none():
    response = make_client().get("/async")

    assert GENERATED.fullmatch(response.headers["x-request-id"])


def test_a_valid_id_from_the_caller_is_kept():
    response = make_client().get("/async", headers={"X-Request-ID": "abc-123.x:y_z"})

    assert response.headers["x-request-id"] == "abc-123.x:y_z"
    assert response.json() == {"id": "abc-123.x:y_z"}


@pytest.mark.parametrize("supplied", ["has space", "x" * 65, "bad/char"])
def test_an_unusable_id_is_replaced(supplied):
    response = make_client().get("/async", headers={"X-Request-ID": supplied})

    assert response.headers["x-request-id"] != supplied
    assert GENERATED.fullmatch(response.headers["x-request-id"])


def test_error_responses_carry_the_id_too():
    response = make_client().get("/no-such-route")

    assert response.status_code == 404
    assert GENERATED.fullmatch(response.headers["x-request-id"])


def test_async_and_threaded_routes_both_see_the_requests_id():
    client = make_client()

    for url in ("/async", "/threaded"):
        response = client.get(url, headers={"X-Request-ID": "same-id-1"})
        assert response.json() == {"id": "same-id-1"}


def test_the_real_app_adds_the_header():
    response = ApiHarness().client.get("/healthz")

    assert GENERATED.fullmatch(response.headers["x-request-id"])


def test_the_log_filter_stamps_records_with_the_current_request_id():
    record = logging.LogRecord("x", logging.INFO, __file__, 1, "message", None, None)

    assert RequestIdFilter().filter(record) is True
    assert record.request_id == "-"

    token = request_id_var.set("req-abc")
    try:
        RequestIdFilter().filter(record)
    finally:
        request_id_var.reset(token)
    assert record.request_id == "req-abc"


def test_log_lines_written_for_a_request_carry_its_id():
    token = request_id_var.set("req-logline-777")
    try:
        app_logger.get_logger("tests.request_id").error("marker-reliability-123")
    finally:
        request_id_var.reset(token)

    lines = [
        line for line in app_logger._LOG_FILE.read_text(encoding="utf-8", errors="replace").splitlines()
        if "marker-reliability-123" in line
    ]
    assert lines
    assert "req-logline-777" in lines[-1]