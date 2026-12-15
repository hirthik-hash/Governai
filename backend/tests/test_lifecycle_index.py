# backend/tests/test_lifecycle_index.py

"""
Phase 7: the in-memory request lifecycle index, the decision logger's listeners that feed it, and
its wiring into a real (database-backed) app. The route's own behaviour is covered by
test_api_lifecycle.py, which now runs against the index.
"""

import fakeredis
import pytest
from fastapi.testclient import TestClient

from api.bootstrap import build_app
from auth.passwords import PasswordService
from core.config import Settings
from core.decision_logger import DecisionLogger, LogEntry, LogEntryType
from core.lifecycle_index import LifecycleIndex
from database.audit_store import PersistentDecisionLogger
from database.repositories import DecisionLogRepository
from database.session import init_db, make_engine, make_session_factory
from fsm.base_fsm import TransitionRecord
from fsm.states import RequestState, SystemState

FAST = PasswordService(time_cost=1, memory_cost=8, parallelism=1)
DEMO_PASSWORD = "Demo-Passw0rd-Change-Me"


def entry(
    request_id="req-1",
    kind=LogEntryType.REQUEST_TRANSITION,
    from_state="idle",
    to_state="request_received",
    timestamp="2026-12-14T10:00:00+00:00",
    snapshot=None,
):
    return LogEntry(
        entry_type=kind, timestamp=timestamp, description="step", from_state=from_state,
        to_state=to_state, request_id=request_id, context_snapshot=snapshot or {},
    )


def record(from_state=RequestState.IDLE, to_state=RequestState.REQUEST_RECEIVED, snapshot=None):
    return TransitionRecord(
        from_state=from_state, to_state=to_state, description="step",
        timestamp="2026-12-14T10:00:00+00:00", context_snapshot=snapshot or {},
    )


class TestIndex:

    def test_a_request_is_tracked_from_its_entries(self):
        index = LifecycleIndex()
        index.apply(entry(timestamp="t1", snapshot={"user_id": "user-003", "resolved_resource_id": "resource-003"}))
        index.apply(entry(from_state="request_received", to_state="parsing_request", timestamp="t2",
                          snapshot={"user_id": "user-003"}))

        (view,) = index.views()

        assert (view.request_id, view.steps, view.current_state) == ("req-1", 2, "parsing_request")
        assert (view.started_at, view.updated_at) == ("t1", "t2")
        assert (view.user_id, view.resource_id) == ("user-003", "resource-003")
        assert view.owners == frozenset({"user-003"})

    def test_entries_without_a_request_id_are_ignored(self):
        index = LifecycleIndex()

        index.apply(entry(request_id="", kind=LogEntryType.SYSTEM_TRANSITION,
                          from_state="system_normal", to_state="degraded_warning"))

        assert len(index) == 0

    def test_a_safe_mode_block_marks_the_request_without_changing_its_state(self):
        index = LifecycleIndex()
        index.apply(entry(from_state="validating_access", to_state="authorized"))
        index.apply(entry(kind=LogEntryType.SAFE_MODE_BLOCK, from_state="", to_state=""))

        (view,) = index.views()

        assert view.blocked is True
        assert view.current_state == "authorized"
        assert view.steps == 2

    def test_the_first_user_and_resource_seen_win_and_every_user_counts_as_an_owner(self):
        index = LifecycleIndex()
        index.apply(entry(snapshot={"user_id": "user-001", "resource_id": "resource-001"}))
        index.apply(entry(snapshot={"user_id": "user-002", "resolved_resource_id": "resource-009"}))

        (view,) = index.views()

        assert (view.user_id, view.resource_id) == ("user-001", "resource-001")
        assert view.owners == frozenset({"user-001", "user-002"})

    def test_load_gives_the_same_result_as_applying_the_entries_one_by_one(self):
        entries = [
            entry(request_id=request_id, to_state=state, timestamp=f"t{number}", snapshot={"user_id": "u"})
            for number, (request_id, state) in enumerate([("a", "x"), ("b", "y"), ("a", "z")])
        ]
        loaded = LifecycleIndex()
        loaded.load(entries)
        applied = LifecycleIndex()
        for item in entries:
            applied.apply(item)

        def by_id(index):
            return sorted(index.views(), key=lambda view: view.request_id)

        assert by_id(loaded) == by_id(applied)


class TestLoggerListeners:

    def test_every_kind_of_entry_is_announced(self):
        logger = DecisionLogger()
        heard = []
        logger.add_listener(heard.append)

        logger.log_request_transition("req-1", record())
        logger.log_system_transition(record(SystemState.SYSTEM_NORMAL, SystemState.DEGRADED_WARNING))
        logger.log_safe_mode_block("req-1", "blocked", {"user_id": "u"})

        assert [e.entry_type for e in heard] == [
            LogEntryType.REQUEST_TRANSITION, LogEntryType.SYSTEM_TRANSITION, LogEntryType.SAFE_MODE_BLOCK,
        ]
        assert heard == logger.all_entries()

    def test_a_failing_listener_breaks_neither_logging_nor_the_other_listeners(self):
        logger = DecisionLogger()
        heard = []

        def broken(logged):
            raise RuntimeError("boom")

        logger.add_listener(broken)
        logger.add_listener(heard.append)

        logger.log_request_transition("req-1", record())

        assert len(heard) == 1
        assert len(logger.all_entries()) == 1

    def test_the_persistent_logger_saves_before_it_announces(self):
        engine = make_engine("sqlite://")
        init_db(engine)
        factory = make_session_factory(engine)
        logger = PersistentDecisionLogger(factory)
        rows_seen = []

        def listener(logged):
            session = factory()
            try:
                rows_seen.append(len(DecisionLogRepository(session).all()))
            finally:
                session.close()

        logger.add_listener(listener)

        logger.log_request_transition("req-1", record(snapshot={"user_id": "u"}))

        assert rows_seen == [1]

    def test_nothing_is_announced_or_kept_when_saving_fails(self):
        def broken_factory():
            raise RuntimeError("database down")

        logger = PersistentDecisionLogger(broken_factory)
        heard = []
        logger.add_listener(heard.append)

        with pytest.raises(RuntimeError):
            logger.log_request_transition("req-1", record())

        assert heard == []
        assert logger.all_entries() == []


def build(db_url):
    settings = Settings(_env_file=None, database_url=db_url, jwt_secret_key="p" * 48)
    return TestClient(build_app(settings, passwords=FAST, redis_client=fakeredis.FakeStrictRedis(decode_responses=True)))


def bearer(client, user_id):
    token = client.post("/auth/login", json={"user_id": user_id, "password": DEMO_PASSWORD}).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


class TestWiring:

    def test_a_restarted_backend_lists_the_same_requests(self, tmp_path):
        db_url = "sqlite:///" + (tmp_path / "restart.db").as_posix()
        first = build(db_url)
        requester = bearer(first, "user-003")
        granted = first.post("/requests", json={"resource_id": "resource-001", "request_id": "req-idx-1"}, headers=requester)
        waiting = first.post("/requests", json={"resource_id": "resource-003", "request_id": "req-idx-2"}, headers=requester)
        assert (granted.status_code, waiting.status_code) == (200, 202)
        before = first.get("/requests/lifecycle", headers=bearer(first, "user-007")).json()
        assert before["total"] == 2
        assert before["stage_counts"]["granted"] == 1
        assert before["stage_counts"]["awaiting_approval"] == 1

        second = build(db_url)   # a new process: the index is rebuilt from the database
        after = second.get("/requests/lifecycle", headers=bearer(second, "user-007")).json()

        assert after == before