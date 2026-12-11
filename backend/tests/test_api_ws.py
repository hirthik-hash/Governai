# backend/tests/test_api_ws.py

"""
Phase 6: the /ws live-update endpoint - sign-in over the socket, who hears
about what, the heartbeat, and the origin check.
"""

import time
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from api.app import create_app
from tests.api_harness import ADMIN_ID, ApiHarness

REQUESTER, APPROVER, OTHER = "user-003", "user-004", "user-001"   # user-003's escalations go to user-004
ESCALATING = {"resource_id": "resource-003"}
GRANTED = {"resource_id": "resource-001"}
ALLOWED = "http://localhost:3000"
EVIL = "http://evil.example.com"


@pytest.fixture
def harness():
    harness = ApiHarness()
    harness.app.state.ws_heartbeat_seconds = 5.0
    return harness


@contextmanager
def live(harness, user_id):
    """A signed-in socket, past the ready message."""
    token = harness.as_user(user_id).token
    with harness.client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "token": token})
        assert ws.receive_json() == {"type": "ready"}
        yield ws


def closes_with(ws):
    with pytest.raises(WebSocketDisconnect) as info:
        ws.receive_json()
    return info.value.code


def event(action, request_id, topic="requests"):
    return {"type": "event", "topic": topic, "action": action, "request_id": request_id}


class TestSignInOverTheSocket:

    def test_a_valid_token_gets_ready(self, harness):
        with live(harness, REQUESTER):
            pass

    def test_a_bad_token_is_closed_with_4401(self, harness):
        with harness.client.websocket_connect("/ws") as ws:
            ws.send_json({"type": "auth", "token": "garbage"})
            assert closes_with(ws) == 4401

    def test_a_first_message_that_is_not_auth_is_closed_with_4400(self, harness):
        with harness.client.websocket_connect("/ws") as ws:
            ws.send_json({"type": "hello"})
            assert closes_with(ws) == 4400

    def test_text_that_is_not_json_is_closed_with_4400(self, harness):
        with harness.client.websocket_connect("/ws") as ws:
            ws.send_text("{nope")
            assert closes_with(ws) == 4400

    def test_silence_is_closed_with_4401(self, harness):
        harness.app.state.ws_auth_timeout = 0.2
        with harness.client.websocket_connect("/ws") as ws:
            assert closes_with(ws) == 4401


class TestOrigin:

    def test_a_browser_origin_that_is_not_allowed_is_refused(self):
        harness = ApiHarness()
        with_cors = TestClient(create_app(pipeline=harness.pipeline, auth_service=harness.auth, cors_origins=[ALLOWED]))

        with pytest.raises(WebSocketDisconnect):
            with with_cors.websocket_connect("/ws", headers={"origin": EVIL}):
                pass
        with pytest.raises(WebSocketDisconnect):   # with no CORS list at all, no browser origin is allowed
            with harness.client.websocket_connect("/ws", headers={"origin": ALLOWED}):
                pass

    def test_an_allowed_origin_can_sign_in(self):
        harness = ApiHarness()
        with_cors = TestClient(create_app(pipeline=harness.pipeline, auth_service=harness.auth, cors_origins=[ALLOWED]))
        token = harness.as_user(REQUESTER).token

        with with_cors.websocket_connect("/ws", headers={"origin": ALLOWED}) as ws:
            ws.send_json({"type": "auth", "token": token})
            assert ws.receive_json() == {"type": "ready"}


class TestWhoHearsWhat:

    def test_the_owner_is_told_when_their_request_is_submitted(self, harness):
        with live(harness, REQUESTER) as ws:
            harness.as_user(REQUESTER).post("/requests", json={**GRANTED, "request_id": "req-ws-001"})

            assert ws.receive_json() == event("submitted", "req-ws-001")

    def test_the_approver_is_told_when_an_escalation_is_parked_for_them(self, harness):
        with live(harness, APPROVER) as ws:
            harness.as_user(REQUESTER).post("/requests", json={**ESCALATING, "request_id": "req-ws-002"})

            assert ws.receive_json() == event("submitted", "req-ws-002")

    def test_an_unrelated_user_hears_nothing(self, harness):
        harness.app.state.ws_heartbeat_seconds = 0.3
        with live(harness, OTHER) as ws:
            harness.as_user(REQUESTER).post("/requests", json={**ESCALATING, "request_id": "req-ws-003"})

            assert ws.receive_json() == {"type": "ping"}

    def test_an_admin_hears_about_anyones_request(self, harness):
        with live(harness, ADMIN_ID) as ws:
            harness.as_user(REQUESTER).post("/requests", json={**ESCALATING, "request_id": "req-ws-004"})

            assert ws.receive_json() == event("submitted", "req-ws-004")

    def test_the_requester_is_told_when_their_escalation_is_resolved(self, harness):
        harness.as_user(REQUESTER).post("/requests", json={**ESCALATING, "request_id": "req-ws-005"})
        with live(harness, REQUESTER) as ws:
            harness.as_user(APPROVER).post("/requests/req-ws-005/resolve", json={"decision": "approved"})

            assert ws.receive_json() == event("resolved", "req-ws-005")

    def test_a_system_health_change_reaches_admins_only(self):
        harness = ApiHarness(failing_health=True)
        harness.app.state.ws_heartbeat_seconds = 0.3
        with live(harness, ADMIN_ID) as admin_ws, live(harness, OTHER) as other_ws:
            harness.as_user(ADMIN_ID).post("/system/health/evaluate")

            assert admin_ws.receive_json() == event("changed", None, topic="system")
            assert other_ws.receive_json() == {"type": "ping"}


class TestConnectionLifecycle:

    def test_the_server_sends_a_heartbeat(self, harness):
        harness.app.state.ws_heartbeat_seconds = 0.1
        with live(harness, REQUESTER) as ws:
            assert ws.receive_json() == {"type": "ping"}

    def test_an_expired_session_is_closed_at_the_next_heartbeat(self, harness):
        harness.app.state.ws_heartbeat_seconds = 0.3
        with live(harness, REQUESTER) as ws:
            harness.clock.advance(3601)   # the token lasts 60 minutes

            assert closes_with(ws) == 4401

    def test_a_closed_socket_is_forgotten(self, harness):
        hub = harness.app.state.event_hub
        with live(harness, REQUESTER):
            assert hub.connection_count() == 1

        for _ in range(50):
            if hub.connection_count() == 0:
                break
            time.sleep(0.02)
        assert hub.connection_count() == 0