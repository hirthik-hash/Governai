# backend/tests/test_database_health_check.py

"""Day 119: the real database health check that replaces the stub in the app's wiring."""

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from agents.recovery_agent import (
    FailureRecoveryAgent,
    check_agent_heartbeats,
    check_database_connectivity,
    check_fsm_integrity,
    make_database_check,
)


def working_factory():
    return sessionmaker(bind=create_engine("sqlite://"))


def unreachable_factory():
    return sessionmaker(bind=create_engine("sqlite:////no/such/directory/governai.db"))


def exploding_factory():
    def factory():
        raise RuntimeError("secret connection string")
    return factory


class TestDatabaseCheck:

    def test_healthy_when_the_database_answers(self):
        result = make_database_check(working_factory())()

        assert result.healthy is True
        assert result.check_name == "database_connectivity"
        assert "STUB" not in result.detail

    def test_unhealthy_when_the_session_factory_raises_and_the_message_is_not_leaked(self):
        result = make_database_check(exploding_factory())()

        assert result.healthy is False
        assert "RuntimeError" in result.detail
        assert "secret" not in result.detail

    def test_unhealthy_when_the_query_itself_fails(self):
        result = make_database_check(unreachable_factory())()

        assert result.healthy is False
        assert "OperationalError" in result.detail

    def test_it_keeps_the_stubs_check_name(self):
        assert make_database_check(working_factory())().check_name == check_database_connectivity().check_name


class TestWithTheRecoveryAgent:

    def test_all_three_checks_pass_together(self):
        agent = FailureRecoveryAgent(
            checks=[make_database_check(working_factory()), check_agent_heartbeats, check_fsm_integrity]
        )

        data = agent.process({}).data

        assert data["overall_healthy"] is True
        assert [r.check_name for r in data["check_results"]] == [
            "database_connectivity", "agent_heartbeats", "fsm_integrity",
        ]

    def test_a_database_failure_degrades_the_system_without_being_critical(self):
        agent = FailureRecoveryAgent(
            checks=[make_database_check(unreachable_factory()), check_agent_heartbeats, check_fsm_integrity]
        )

        data = agent.evaluate_and_transition().data

        assert data["unhealthy_checks"] == ["database_connectivity"]
        assert data["critical_failure_detected"] is False
        assert data["fsm_state"] == "degraded_warning"