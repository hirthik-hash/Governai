"""A production database must not hold the public demo accounts.

The demo data (user-001 to user-024, with user-007 an administrator) shares one published password. Development and
test builds create it on purpose. If a database that was filled that way is later used with APP_ENV=production, those
accounts would still be there, so start-up refuses instead of running with a known password.
"""

from typing import Iterable

from sqlalchemy import bindparam, text

from database.session import session_scope


def refuse_demo_accounts(session_factory, demo_user_ids: Iterable[str]) -> None:
    ids = sorted(set(demo_user_ids))
    if not ids:
        return
    query = text("SELECT id FROM users WHERE id IN :ids ORDER BY id").bindparams(bindparam("ids", expanding=True))
    with session_scope(session_factory) as session:
        found = [row[0] for row in session.execute(query, {"ids": ids})]
    if found:
        shown = ", ".join(found[:5]) + (" and others" if len(found) > 5 else "")
        raise RuntimeError(
            f"This database contains the public demo accounts ({shown}). Their password is published, so it must not "
            "be used in production. Start from an empty database and create your first administrator with manage.py, "
            "or use APP_ENV=development for the demo."
        )