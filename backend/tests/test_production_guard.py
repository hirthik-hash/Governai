"""A production database must not hold the public demo accounts, and start-up checks it."""

import inspect

import pytest
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

from api import bootstrap
from api.production_guard import refuse_demo_accounts


@pytest.fixture
def session_factory():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    bootstrap.init_db(engine)
    return bootstrap.make_session_factory(engine)


def _seed_demo_accounts(factory):
    with bootstrap.session_scope(factory) as session:
        bootstrap.seed_database(session, users=bootstrap.DEMO_USERS, resources=bootstrap.DEMO_RESOURCES)


class TestRefuseDemoAccounts:
    def test_an_empty_database_is_accepted(self, session_factory):
        refuse_demo_accounts(session_factory, [user.id for user in bootstrap.DEMO_USERS])

    def test_a_database_with_the_demo_accounts_is_refused(self, session_factory):
        _seed_demo_accounts(session_factory)
        with pytest.raises(RuntimeError, match="public demo accounts"):
            refuse_demo_accounts(session_factory, [user.id for user in bootstrap.DEMO_USERS])

    def test_only_the_ids_it_is_given_count(self, session_factory):
        _seed_demo_accounts(session_factory)
        refuse_demo_accounts(session_factory, ["acme-admin"])

    def test_start_up_calls_the_guard_outside_development_and_test(self):
        source = inspect.getsource(bootstrap.build_app)
        assert "refuse_demo_accounts" in source
        assert "is_local()" in source