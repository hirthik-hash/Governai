# backend/tests/test_api_governance.py

"""
Day 112: the read-only governance views - GET /fsm/definition (the rulebook,
read straight from fsm.transitions) and GET /requests/{id}/timeline (one
request's real path through GovernanceFSM, from the decision log).
"""

import pytest

from fsm.states import TERMINAL_REQUEST_STATES, RequestState, SystemState
from fsm.transitions import SYSTEM_TRANSITIONS, TRANSITIONS
from tests.api_harness import ADMIN_ID, ApiHarness

REQUESTER, APPROVER, OTHER = "user-003", "user-004", "user-001"   # user-003's escalations go to user-004
ESCALATING = {"resource_id": "resource-003"}
GRANTED = {"resource_id": "resource-001"}


@pytest.fixture
def harness():
    return ApiHarness()


def timeline(user, request_id):
    response = user.get(f"/requests/{request_id}/timeline")
    assert response.status_code == 200, response.text
    return response.json()


def assert_unbroken_path(body):
    """Sequence numbers run 1..n, and every state move starts where the last one ended."""
    assert [s["sequence"] for s in body["steps"]] == list(range(1, len(body["steps"]) + 1))
    moves = [s for s in body["steps"] if s["entry_type"] == "request_transition"]
    assert moves[0]["from_state"] == "idle"
    for before, after in zip(moves, moves[1:]):
        assert after["from_state"] == before["to_state"]


class TestAuthentication:

    @pytest.mark.parametrize("url", ["/fsm/definition", "/requests/req-x/timeline"])
    def test_no_token_is_401(self, harness, url):
        assert harness.client.get(url).status_code == 401


class TestFsmDefinition:

    def test_governance_states_match_the_enum(self, harness):
        body = harness.as_user(ADMIN_ID).get("/fsm/definition").json()["governance"]

        assert [s["id"] for s in body["states"]] == [s.value for s in RequestState]
        assert len(body["states"]) == len(RequestState)

    def test_governance_initial_and_terminal_states(self, harness):
        body = harness.as_user(ADMIN_ID).get("/fsm/definition").json()["governance"]

        assert body["initial_state"] == "idle"
        assert {s["id"] for s in body["states"] if s["terminal"]} == {s.value for s in TERMINAL_REQUEST_STATES}

    def test_governance_transitions_match_the_rulebook(self, harness):
        body = harness.as_user(ADMIN_ID).get("/fsm/definition").json()["governance"]

        assert len(body["transitions"]) == len(TRANSITIONS)
        assert {(t["from_state"], t["to_state"]) for t in body["transitions"]} == {
            (t.from_state.value, t.to_state.value) for t in TRANSITIONS
        }
        assert "is_hard_denied" in {t["condition"] for t in body["transitions"]}
        known = {s["id"] for s in body["states"]}
        assert all(t["from_state"] in known and t["to_state"] in known for t in body["transitions"])
        assert all(t["description"] for t in body["transitions"])

    def test_recovery_definition(self, harness):
        body = harness.as_user(ADMIN_ID).get("/fsm/definition").json()["recovery"]

        assert body["initial_state"] == "system_normal"
        assert [s["id"] for s in body["states"]] == [s.value for s in SystemState]
        assert not any(s["terminal"] for s in body["states"])
        assert len(body["transitions"]) == len(SYSTEM_TRANSITIONS)

    def test_any_authenticated_user_may_read_it(self, harness):
        assert harness.as_user(OTHER).get("/fsm/definition").status_code == 200


class TestTimeline:

    def test_granted_request_runs_idle_to_closed(self, harness):
        admin = harness.as_user(ADMIN_ID)
        admin.post("/requests", json={**GRANTED, "request_id": "req-tl-001"})

        body = timeline(admin, "req-tl-001")

        assert_unbroken_path(body)
        assert body["current_state"] == "closed"
        assert body["finished"] is True
        assert body["pending"] is False
        assert body["final_decision"] == "GRANTED"

    def test_pending_escalation_stops_at_manager_review_and_owner_can_read_it(self, harness):
        requester = harness.as_user(REQUESTER)
        requester.post("/requests", json={**ESCALATING, "request_id": "req-tl-002"})

        body = timeline(requester, "req-tl-002")

        assert_unbroken_path(body)
        assert body["current_state"] == "manager_review"
        assert body["finished"] is False
        assert body["pending"] is True
        assert body["final_decision"] is None

    def test_path_grows_after_approval(self, harness):
        requester = harness.as_user(REQUESTER)
        requester.post("/requests", json={**ESCALATING, "request_id": "req-tl-003"})
        before = timeline(requester, "req-tl-003")

        harness.as_user(APPROVER).post("/requests/req-tl-003/resolve", json={"decision": "approved"})
        after = timeline(requester, "req-tl-003")

        assert_unbroken_path(after)
        assert len(after["steps"]) > len(before["steps"])
        assert after["current_state"] == "closed"
        assert after["finished"] is True
        assert after["pending"] is False
        assert after["final_decision"] == "GRANTED"

    def test_rejection_ends_in_denied_final(self, harness):
        requester = harness.as_user(REQUESTER)
        requester.post("/requests", json={**ESCALATING, "request_id": "req-tl-004"})
        harness.as_user(APPROVER).post("/requests/req-tl-004/resolve", json={"decision": "rejected"})

        body = timeline(requester, "req-tl-004")

        assert_unbroken_path(body)
        assert body["current_state"] == "denied_final"
        assert body["finished"] is True
        assert body["final_decision"] == "DENIED"

    def test_admin_can_read_anyones_timeline(self, harness):
        harness.as_user(REQUESTER).post("/requests", json={**ESCALATING, "request_id": "req-tl-005"})

        assert timeline(harness.as_user(ADMIN_ID), "req-tl-005")["request_id"] == "req-tl-005"

    def test_everyone_else_gets_the_same_404_as_an_unknown_id(self, harness):
        harness.as_user(REQUESTER).post("/requests", json={**ESCALATING, "request_id": "req-tl-006"})

        not_the_owner = harness.as_user(OTHER).get("/requests/req-tl-006/timeline")
        the_approver = harness.as_user(APPROVER).get("/requests/req-tl-006/timeline")
        unknown = harness.as_user(ADMIN_ID).get("/requests/req-does-not-exist/timeline")

        for response in (not_the_owner, the_approver, unknown):
            assert response.status_code == 404
            assert "No timeline found" in response.json()["detail"]

    def test_steps_expose_no_context_snapshot(self, harness):
        admin = harness.as_user(ADMIN_ID)
        admin.post("/requests", json={**GRANTED, "request_id": "req-tl-007"})

        body = timeline(admin, "req-tl-007")

        for step in body["steps"]:
            assert set(step) == {"sequence", "entry_type", "timestamp", "from_state", "to_state", "description"}

    def test_safe_mode_block_appears_as_a_step_without_states(self):
        harness = ApiHarness(failing_health=True)
        harness.force_safe_mode()
        admin = harness.as_user(ADMIN_ID)
        submitted = admin.post("/requests", json={**GRANTED, "request_id": "req-tl-008"})
        assert submitted.json()["status"] == "blocked_safe_mode"

        body = timeline(admin, "req-tl-008")

        blocks = [s for s in body["steps"] if s["entry_type"] == "safe_mode_block"]
        assert len(blocks) == 1
        assert blocks[0]["from_state"] is None and blocks[0]["to_state"] is None
        assert body["current_state"] == "authorized"
        assert body["finished"] is False
        assert body["final_decision"] == "PENDING"