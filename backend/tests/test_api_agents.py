# backend/tests/test_api_agents.py

"""
Day 117: GET /agents - the agent roster and live status (admin only).
Ollama is replaced by a tiny stub: these tests never need a real server.
"""

from agents.policy_agent import PolicyIntelligenceAgent
from ai.ollama_client import OllamaClient, OllamaModelNotFoundError
from tests.api_harness import ADMIN_ID, ApiHarness

REQUESTER, OTHER = "user-003", "user-001"
ESCALATING = {"resource_id": "resource-003"}
GRANTED = {"resource_id": "resource-001"}
KEYS = [
    "request_understanding", "access_validation", "security_risk",
    "escalation", "audit_compliance", "failure_recovery", "policy_intelligence",
]


class StubOllama:
    """Stands in for OllamaClient: only what the status check calls."""

    def __init__(self, up=True, installed=True, model="test-model"):
        self.model = model
        self._up = up
        self._installed = installed

    def is_available(self):
        return self._up

    def ensure_model_available(self):
        if not self._installed:
            raise OllamaModelNotFoundError(f"Model '{self.model}' is not available")


def agents_body(user):
    response = user.get("/agents")
    assert response.status_code == 200, response.text
    return response.json()


def by_key(body, key):
    return next(a for a in body["agents"] if a["key"] == key)


def facts_of(agent):
    return {f["label"]: f["value"] for f in agent["facts"]}


def give_policy_agent(harness, **stub_options):
    harness.app.state.policy_agent = PolicyIntelligenceAgent(StubOllama(**stub_options), None)


class TestAccess:

    def test_no_token_is_401(self):
        assert ApiHarness().client.get("/agents").status_code == 401

    def test_non_admin_is_403(self):
        assert ApiHarness().as_user(OTHER).get("/agents").status_code == 403


class TestRoster:

    def test_lists_the_seven_agents_in_order(self):
        body = agents_body(ApiHarness().as_user(ADMIN_ID))

        assert [a["number"] for a in body["agents"]] == [1, 2, 3, 4, 5, 6, 7]
        assert [a["key"] for a in body["agents"]] == KEYS

    def test_only_policy_intelligence_is_ai_and_advisory(self):
        body = agents_body(ApiHarness().as_user(ADMIN_ID))

        assert [a["key"] for a in body["agents"] if a["kind"] == "ai_advisory"] == ["policy_intelligence"]
        assert [a["key"] for a in body["agents"] if a["influence"] == "Advisory only"] == ["policy_intelligence"]

    def test_statuses_on_a_healthy_system(self):
        body = agents_body(ApiHarness().as_user(ADMIN_ID))

        for key in KEYS[:6]:
            assert by_key(body, key)["status"] == "ok", key
        assert by_key(body, "policy_intelligence")["status"] == "not_configured"


class TestLiveFacts:

    def test_audit_agent_counts_the_ledger(self):
        harness = ApiHarness()
        admin = harness.as_user(ADMIN_ID)
        assert facts_of(by_key(agents_body(admin), "audit_compliance"))["Records in the ledger"] == "0"

        admin.post("/requests", json={**GRANTED, "request_id": "req-ag-001"})

        assert facts_of(by_key(agents_body(admin), "audit_compliance"))["Records in the ledger"] == "1"

    def test_escalation_agent_counts_pending_requests(self):
        harness = ApiHarness()
        harness.as_user(REQUESTER).post("/requests", json={**ESCALATING, "request_id": "req-ag-002"})

        facts = facts_of(by_key(agents_body(harness.as_user(ADMIN_ID)), "escalation"))

        assert facts["Waiting for a decision"] == "1"
        assert facts["Approval window"] == "1800 seconds"

    def test_recovery_agent_reports_the_system_state(self):
        body = agents_body(ApiHarness().as_user(ADMIN_ID))
        facts = facts_of(by_key(body, "failure_recovery"))

        assert body["system_state"] == "system_normal"
        assert body["safe_mode"] is False
        assert facts["System state"] == "system_normal"
        assert facts["Safe mode"] == "off"
        assert facts["Failing checks"] == "none"

    def test_safe_mode_makes_the_recovery_agent_degraded(self):
        harness = ApiHarness(failing_health=True)
        harness.force_safe_mode()

        body = agents_body(harness.as_user(ADMIN_ID))
        recovery = by_key(body, "failure_recovery")

        assert body["safe_mode"] is True
        assert body["system_state"] == "safe_mode_active"
        assert recovery["status"] == "degraded"
        assert facts_of(recovery)["Safe mode"] == "on"


class TestPolicyIntelligence:

    def test_reachable_with_the_model_installed(self):
        harness = ApiHarness()
        give_policy_agent(harness)

        policy = by_key(agents_body(harness.as_user(ADMIN_ID)), "policy_intelligence")

        assert policy["status"] == "ok"
        assert facts_of(policy) == {"Model": "test-model", "Ollama server": "reachable"}

    def test_a_missing_model_is_degraded_and_names_the_fix(self):
        harness = ApiHarness()
        give_policy_agent(harness, installed=False)

        policy = by_key(agents_body(harness.as_user(ADMIN_ID)), "policy_intelligence")

        assert policy["status"] == "degraded"
        assert "ollama pull test-model" in policy["detail"]

    def test_ollama_down_is_unavailable_but_system_health_is_unaffected(self):
        harness = ApiHarness()
        give_policy_agent(harness, up=False)
        admin = harness.as_user(ADMIN_ID)

        body = agents_body(admin)

        assert by_key(body, "policy_intelligence")["status"] == "unavailable"
        assert facts_of(by_key(body, "policy_intelligence"))["Ollama server"] == "not reachable"
        assert body["system_state"] == "system_normal"
        assert body["safe_mode"] is False
        assert by_key(body, "failure_recovery")["status"] == "ok"
        assert admin.get("/system/health").json()["overall_healthy"] is True


class TestAccessors:

    def test_the_model_and_client_are_readable(self):
        client = OllamaClient("http://localhost:11434", "some-model")
        try:
            assert client.model == "some-model"
            assert PolicyIntelligenceAgent(client, None).ollama_client is client
        finally:
            client.close()