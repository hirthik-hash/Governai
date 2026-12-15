# backend/tests/test_database_pragmas.py

"""Phase 7: SQLite's journal mode and synchronous setting, chosen through make_engine() and Settings."""

import pytest
from pydantic import ValidationError

from core.config import Settings
from database.session import make_engine


def pragma(engine, name):
    with engine.connect() as connection:
        return connection.exec_driver_sql(f"PRAGMA {name}").scalar()


@pytest.fixture
def db_url(tmp_path):
    return "sqlite:///" + (tmp_path / "pragmas.db").as_posix()


@pytest.fixture
def engines():
    created = []
    yield created
    for engine in created:   # release the files before pytest removes the temp folder
        engine.dispose()


def build(engines, url, **kwargs):
    engine = make_engine(url, **kwargs)
    engines.append(engine)
    return engine


def test_the_defaults_keep_the_behaviour_of_earlier_phases(engines, db_url):
    engine = build(engines, db_url)

    assert pragma(engine, "journal_mode") == "delete"
    assert pragma(engine, "synchronous") == 2   # FULL


def test_wal_mode_is_applied_to_a_file_database(engines, db_url):
    engine = build(engines, db_url, journal_mode="WAL")

    assert pragma(engine, "journal_mode") == "wal"
    assert pragma(engine, "synchronous") == 2   # still FULL


def test_normal_synchronous_is_applied(engines, db_url):
    engine = build(engines, db_url, journal_mode="WAL", synchronous="NORMAL")

    assert pragma(engine, "synchronous") == 1   # NORMAL


@pytest.mark.parametrize("kwargs", [{"journal_mode": "TRUNCATE"}, {"synchronous": "OFF"}])
def test_unknown_or_unsafe_modes_are_refused(db_url, kwargs):
    with pytest.raises(ValueError):
        make_engine(db_url, **kwargs)


def test_in_memory_databases_ignore_the_choice(engines):
    engine = build(engines, "sqlite://", journal_mode="WAL", synchronous="NORMAL")

    assert pragma(engine, "journal_mode") == "memory"


def test_foreign_keys_stay_on(engines, db_url):
    engine = build(engines, db_url, journal_mode="WAL", synchronous="NORMAL")

    assert pragma(engine, "foreign_keys") == 1


def test_settings_default_to_wal_with_full_durability_and_accept_the_allowed_values():
    defaults = Settings(_env_file=None)
    chosen = Settings(_env_file=None, sqlite_journal_mode="WAL", sqlite_synchronous="NORMAL")

    assert (defaults.sqlite_journal_mode, defaults.sqlite_synchronous) == ("WAL", "FULL")
    assert (chosen.sqlite_journal_mode, chosen.sqlite_synchronous) == ("WAL", "NORMAL")


def test_settings_refuse_anything_else():
    with pytest.raises(ValidationError):
        Settings(_env_file=None, sqlite_journal_mode="TRUNCATE")
    with pytest.raises(ValidationError):
        Settings(_env_file=None, sqlite_synchronous="OFF")