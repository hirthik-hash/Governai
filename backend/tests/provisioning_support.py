# backend/tests/provisioning_support.py

"""Helpers shared by the provisioning tests: a real database-backed runtime on an in-memory SQLite database."""

from pathlib import Path

from auth.passwords import PasswordService
from auth.service import AuthService
from auth.tokens import TokenService
from database.credentials import DatabaseCredentialStore
from database.directory import DatabaseDirectory
from database.models import UserModel
from database.roles import DatabaseRoleStore
from database.session import init_db, make_engine, make_session_factory
from manage import Runtime

EXAMPLE_FILE = Path(__file__).resolve().parents[2] / "deploy" / "org.example.json"


def make_runtime() -> Runtime:
    engine = make_engine("sqlite://")
    init_db(engine)
    session_factory = make_session_factory(engine)
    credentials = DatabaseCredentialStore(session_factory)
    auth_service = AuthService(
        credentials=credentials,
        directory=DatabaseDirectory(session_factory),
        passwords=PasswordService(time_cost=1, memory_cost=8, parallelism=1),
        tokens=TokenService("t" * 40, expiry_minutes=60),
        roles=DatabaseRoleStore(session_factory),
    )
    return Runtime(session_factory=session_factory, auth_service=auth_service, credentials=credentials, description="sqlite://")


def base_org() -> dict:
    """A small valid organisation. A fresh copy every call, so a test can change it freely."""
    return {
        "users": [
            {"id": "ada", "name": "Ada Okoye", "department": "security", "role": "Head of Security",
             "clearance_level": 5, "admin": True},
            {"id": "ben", "name": "Ben Carter", "department": "finance", "role": "Finance Director",
             "clearance_level": 4, "reports_to": "ada"},
            {"id": "chloe", "name": "Chloe Dubois", "department": "finance", "role": "Financial Analyst",
             "clearance_level": 1, "reports_to": "ben"},
        ],
        "resources": [
            {"id": "handbook", "name": "Employee Handbook", "department": "hr",
             "sensitivity": "public", "resource_type": "document"},
        ],
    }


def api_role_of(runtime: Runtime, user_id: str) -> str:
    session = runtime.session_factory()
    try:
        return session.get(UserModel, user_id).api_role
    finally:
        session.close()