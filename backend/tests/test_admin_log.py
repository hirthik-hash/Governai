# backend/tests/test_admin_log.py

"""Phase 9: the admin action log is append-only, and reads newest first."""

import pytest
from sqlalchemy import select

from data.seed_data import User
from database.admin_actions import add_action, list_actions
from database.models import AdminActionImmutableError, AdminActionModel
from database.seeding import seed_database
from database.session import init_db, make_engine, make_session_factory, session_scope


@pytest.fixture
def factory():
    engine = make_engine("sqlite://")
    init_db(engine)
    session_factory = make_session_factory(engine)
    with session_scope(session_factory) as session:
        seed_database(session, users=[User(id="u1", name="Una", department="d", role="r", clearance_level=1)], resources=[])
    return session_factory


def test_a_stored_action_cannot_be_changed_or_deleted(factory):
    with session_scope(factory) as session:
        add_action(session, "u1", "user_created", "user", "u2", {"x": 1})

    session = factory()
    try:
        row = session.scalars(select(AdminActionModel)).one()
        row.details = {"x": 2}
        with pytest.raises(AdminActionImmutableError):
            session.flush()
        session.rollback()
        session.delete(session.scalars(select(AdminActionModel)).one())
        with pytest.raises(AdminActionImmutableError):
            session.flush()
    finally:
        session.rollback()
        session.close()


def test_actions_read_newest_first_with_a_total_and_a_target_filter(factory):
    with session_scope(factory) as session:
        for target in ("a", "b", "a"):
            add_action(session, "u1", "user_edited", "user", target, {})

    items, total = list_actions(factory, limit=2)
    only_a, only_a_total = list_actions(factory, target_id="a")

    assert total == 3 and [i.target_id for i in items] == ["a", "b"]
    assert only_a_total == 2 and all(i.target_id == "a" for i in only_a)