# backend/tests/test_api_lifecycle.py

"""
Day 115: GET /requests/lifecycle - every request the caller may see, newest
activity first, with where each one stands now.
"""

import pytest

from tests.api_harness import ADMIN_ID, ApiHarness

REQUESTER, APPROVER, OTHER = "user-003", "user-004", "user-001"   # user-003's escalations go to user-004
ESCALATING = {"resource_id": "resource-003"}
GRANTED = {"resource_id": "resource-001"}
STAGES = {"in_progress", "awaiting_approval", "granted", "denied", "blocked"}
ITEM_FIELDS = {
    "request_id", "user_id", "resource_id", "started_at", "updated_at", "steps",
    "current_state", "stage", "finished", "pending", "final_decision",
}


@pytest.fixture
def harness():
    return ApiHarness()


def lifecycle(user, **params):
    response = user.get("/requests/lifecycle", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def item_for(body, request_id):
    matches = [i for i in body["items"] if i["request_id"] == request_id]
    assert len(matches) == 1
    return matches[0]


def ids(body):
    return [i["request_id"] for i in body["items"]]


class TestAuthentication:

    def test_no_token_is_401(self, harness):
        assert harness.client.get("/requests/lifecycle").status_code == 401


class TestShape:

    def test_empty_ledger(self, harness):
        body = lifecycle(harness.as_user(ADMIN_ID))

        assert body == {"total": 0, "count": 0, "stage_counts": {s: 0 for s in STAGES}, "items": []}

    def test_items_expose_only_summary_fields(self, harness):
        admin = harness.as_user(ADMIN_ID)
        admin.post("/requests", json={**GRANTED, "request_id": "req-lc-001"})

        item = item_for(lifecycle(admin), "req-lc-001")

        assert set(item) == ITEM_FIELDS


class TestStages:

    def test_granted_request(self, harness):
        admin = harness.as_user(ADMIN_ID)
        admin.post("/requests", json={**GRANTED, "request_id": "req-lc-002"})

        body = lifecycle(admin)
        item = item_for(body, "req-lc-002")

        assert item["stage"] == "granted"
        assert item["current_state"] == "closed"
        assert item["finished"] is True and item["pending"] is False
        assert item["final_decision"] == "GRANTED"
        assert item["user_id"] == ADMIN_ID
        assert body["stage_counts"]["granted"] == 1
        timeline = admin.get("/requests/req-lc-002/timeline").json()
        assert item["steps"] == len(timeline["steps"])

    def test_pending_escalation_then_approval(self, harness):
        requester = harness.as_user(REQUESTER)
        requester.post("/requests", json={**ESCALATING, "request_id": "req-lc-003"})

        before = item_for(lifecycle(requester), "req-lc-003")
        assert before["stage"] == "awaiting_approval"
        assert before["current_state"] == "manager_review"
        assert before["pending"] is True and before["finished"] is False
        assert before["final_decision"] is None
        assert before["user_id"] == REQUESTER

        harness.as_user(APPROVER).post("/requests/req-lc-003/resolve", json={"decision": "approved"})

        after = item_for(lifecycle(requester), "req-lc-003")
        assert after["stage"] == "granted"
        assert after["pending"] is False and after["finished"] is True
        assert after["final_decision"] == "GRANTED"
        assert after["steps"] > before["steps"]

    def test_rejected_request_is_denied(self, harness):
        requester = harness.as_user(REQUESTER)
        requester.post("/requests", json={**ESCALATING, "request_id": "req-lc-004"})
        harness.as_user(APPROVER).post("/requests/req-lc-004/resolve", json={"decision": "rejected"})

        body = lifecycle(requester)
        item = item_for(body, "req-lc-004")

        assert item["stage"] == "denied"
        assert item["current_state"] == "denied_final"
        assert item["final_decision"] == "DENIED"
        assert body["stage_counts"]["denied"] == 1

    def test_safe_mode_block_is_blocked(self):
        harness = ApiHarness(failing_health=True)
        harness.force_safe_mode()
        admin = harness.as_user(ADMIN_ID)
        submitted = admin.post("/requests", json={**GRANTED, "request_id": "req-lc-005"})
        assert submitted.json()["status"] == "blocked_safe_mode"

        body = lifecycle(admin)
        item = item_for(body, "req-lc-005")

        assert item["stage"] == "blocked"
        assert item["finished"] is False and item["pending"] is False
        assert item["final_decision"] == "PENDING"
        assert body["stage_counts"]["blocked"] == 1


class TestVisibility:

    def test_non_admin_sees_only_their_own_requests(self, harness):
        harness.as_user(REQUESTER).post("/requests", json={**ESCALATING, "request_id": "req-lc-006"})
        harness.as_user(OTHER).post("/requests", json={**GRANTED, "request_id": "req-lc-007"})

        mine = lifecycle(harness.as_user(OTHER))

        assert ids(mine) == ["req-lc-007"]
        assert mine["total"] == 1
        assert mine["stage_counts"]["awaiting_approval"] == 0

    def test_the_approver_does_not_see_the_requesters_pending_request(self, harness):
        harness.as_user(REQUESTER).post("/requests", json={**ESCALATING, "request_id": "req-lc-008"})

        assert lifecycle(harness.as_user(APPROVER))["items"] == []

    def test_admin_sees_everyone(self, harness):
        harness.as_user(REQUESTER).post("/requests", json={**ESCALATING, "request_id": "req-lc-009"})
        harness.as_user(OTHER).post("/requests", json={**GRANTED, "request_id": "req-lc-010"})

        body = lifecycle(harness.as_user(ADMIN_ID))

        assert set(ids(body)) == {"req-lc-009", "req-lc-010"}
        assert body["total"] == 2


class TestOrderingAndLimit:

    def test_newest_activity_first(self, harness):
        requester = harness.as_user(REQUESTER)
        requester.post("/requests", json={**ESCALATING, "request_id": "req-lc-011"})
        requester.post("/requests", json={**ESCALATING, "request_id": "req-lc-012"})
        admin = harness.as_user(ADMIN_ID)
        assert ids(lifecycle(admin)) == ["req-lc-012", "req-lc-011"]

        harness.as_user(APPROVER).post("/requests/req-lc-011/resolve", json={"decision": "approved"})

        assert ids(lifecycle(admin)) == ["req-lc-011", "req-lc-012"]

    def test_limit_trims_the_items_but_not_the_totals(self, harness):
        requester = harness.as_user(REQUESTER)
        for number in (13, 14, 15):
            requester.post("/requests", json={**ESCALATING, "request_id": f"req-lc-0{number}"})

        body = lifecycle(harness.as_user(ADMIN_ID), limit=2)

        assert body["total"] == 3
        assert body["count"] == 2
        assert ids(body) == ["req-lc-015", "req-lc-014"]
        assert body["stage_counts"]["awaiting_approval"] == 3

    @pytest.mark.parametrize("limit", [0, 501])
    def test_limit_is_validated(self, harness, limit):
        response = harness.as_user(ADMIN_ID).get("/requests/lifecycle", params={"limit": limit})

        assert response.status_code == 422