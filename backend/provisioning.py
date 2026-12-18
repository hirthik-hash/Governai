# backend/provisioning.py

"""
Creating the first users and resources of a real (non-demo) deployment (Phase 8).

A production backend seeds no users, so nobody can sign in until someone is created here. This module is the
logic behind manage.py: it checks an organisation file, adds the people and resources it lists, makes some of
them administrators and sets passwords. Passwords are never read from a file and are never stored in clear text.

The organisation file is JSON (deploy/org.example.json is a template):

    {
      "users": [
        {"id": "ada", "name": "Ada Okoye", "department": "security", "role": "Head of Security",
         "clearance_level": 5, "admin": true},
        {"id": "ben", "name": "Ben Carter", "department": "finance", "role": "Finance Director",
         "clearance_level": 4, "reports_to": "ada"}
      ],
      "resources": [
        {"id": "handbook", "name": "Employee Handbook", "department": "hr",
         "sensitivity": "public", "resource_type": "document"}
      ]
    }

reports_to names the person's direct approver. Anyone or anything already in the database is left unchanged.
"""

import re
import secrets
import string
from dataclasses import dataclass
from typing import Optional

from sqlalchemy import func, select

from data.seed_data import Resource, Sensitivity, User
from database.models import ResourceModel, UserModel
from database.seeding import seed_database
from database.session import session_scope

ID_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}")
MAX_TEXT_LENGTH = 100
MIN_CLEARANCE = 0
MAX_CLEARANCE = 5
ROLE_ADMIN = "admin"

_USER_REQUIRED = {"id", "name", "department", "role", "clearance_level"}
_USER_OPTIONAL = {"reports_to", "is_blacklisted", "admin"}
_RESOURCE_KEYS = {"id", "name", "department", "sensitivity", "resource_type"}

# Characters that are easy to mix up when a password is copied by hand are left out.
_LOWER = "".join(c for c in string.ascii_lowercase if c not in "lo")
_UPPER = "".join(c for c in string.ascii_uppercase if c not in "IO")
_DIGITS = "".join(c for c in string.digits if c not in "01")
_SYMBOLS = "-_"


class SpecError(ValueError):
    """The organisation file (or the change asked for) is not usable. .problems lists everything wrong."""

    def __init__(self, problems: list[str]):
        super().__init__("; ".join(problems))
        self.problems = list(problems)


@dataclass(frozen=True)
class OrganisationSpec:
    users: list
    resources: list
    admin_ids: frozenset


@dataclass
class ProvisionResult:
    users_created: list
    users_skipped: list      # already existed: left unchanged
    resources_created: list
    resources_skipped: list
    admins_set: list
    passwords_set: list
    warnings: list


def _text(raw: dict, key: str, label: str, problems: list[str]) -> Optional[str]:
    value = raw.get(key)
    if not isinstance(value, str) or not value.strip():
        problems.append(f"{label}.{key}: must be non-empty text")
        return None
    if len(value.strip()) > MAX_TEXT_LENGTH:
        problems.append(f"{label}.{key}: longer than {MAX_TEXT_LENGTH} characters")
        return None
    return value.strip()


def _identifier(raw: dict, key: str, label: str, problems: list[str]) -> Optional[str]:
    value = raw.get(key)
    if not isinstance(value, str) or not ID_PATTERN.fullmatch(value):
        problems.append(f"{label}.{key}: must be 1-64 letters, digits, '.', '_' or '-', starting with a letter or digit")
        return None
    return value


def _parse_users(raw_users: list, problems: list[str]):
    users, admin_ids, seen = [], set(), set()
    for index, raw in enumerate(raw_users):
        label = f"users[{index}]"
        if not isinstance(raw, dict):
            problems.append(f"{label}: must be an object")
            continue
        before = len(problems)
        missing = sorted(_USER_REQUIRED - set(raw))
        unknown = sorted(set(raw) - _USER_REQUIRED - _USER_OPTIONAL)
        if missing:
            problems.append(f"{label}: missing {missing}")
        if unknown:
            problems.append(f"{label}: unknown keys {unknown}")

        user_id = _identifier(raw, "id", label, problems) if "id" in raw else None
        if user_id is not None:
            if user_id in seen:
                problems.append(f"{label}.id: '{user_id}' appears more than once")
            seen.add(user_id)
        name = _text(raw, "name", label, problems) if "name" in raw else None
        department = _text(raw, "department", label, problems) if "department" in raw else None
        role = _text(raw, "role", label, problems) if "role" in raw else None

        clearance = raw.get("clearance_level")
        if "clearance_level" in raw and (
            isinstance(clearance, bool) or not isinstance(clearance, int) or not MIN_CLEARANCE <= clearance <= MAX_CLEARANCE
        ):
            problems.append(f"{label}.clearance_level: must be a whole number from {MIN_CLEARANCE} to {MAX_CLEARANCE}")

        flags = {}
        for key in ("is_blacklisted", "admin"):
            value = raw.get(key, False)
            if not isinstance(value, bool):
                problems.append(f"{label}.{key}: must be true or false")
            flags[key] = value

        reports_to = raw.get("reports_to") or ""
        if reports_to:
            if _identifier(raw, "reports_to", label, problems) is not None and reports_to == user_id:
                problems.append(f"{label}.reports_to: nobody may report to themselves")

        if len(problems) == before:
            users.append(User(
                id=user_id, name=name, department=department, role=role, clearance_level=clearance,
                is_blacklisted=flags["is_blacklisted"], reports_to=reports_to,
            ))
            if flags["admin"]:
                admin_ids.add(user_id)
    return users, admin_ids


def _parse_resources(raw_resources: list, problems: list[str]):
    resources, seen = [], set()
    allowed = [sensitivity.value for sensitivity in Sensitivity]
    for index, raw in enumerate(raw_resources):
        label = f"resources[{index}]"
        if not isinstance(raw, dict):
            problems.append(f"{label}: must be an object")
            continue
        before = len(problems)
        missing = sorted(_RESOURCE_KEYS - set(raw))
        unknown = sorted(set(raw) - _RESOURCE_KEYS)
        if missing:
            problems.append(f"{label}: missing {missing}")
        if unknown:
            problems.append(f"{label}: unknown keys {unknown}")

        resource_id = _identifier(raw, "id", label, problems) if "id" in raw else None
        if resource_id is not None:
            if resource_id in seen:
                problems.append(f"{label}.id: '{resource_id}' appears more than once")
            seen.add(resource_id)
        name = _text(raw, "name", label, problems) if "name" in raw else None
        department = _text(raw, "department", label, problems) if "department" in raw else None
        resource_type = _text(raw, "resource_type", label, problems) if "resource_type" in raw else None
        sensitivity = None
        if "sensitivity" in raw:
            if isinstance(raw["sensitivity"], str) and raw["sensitivity"] in allowed:
                sensitivity = Sensitivity(raw["sensitivity"])
            else:
                problems.append(f"{label}.sensitivity: must be one of {allowed}")

        if len(problems) == before:
            resources.append(Resource(
                id=resource_id, name=name, department=department, sensitivity=sensitivity, resource_type=resource_type,
            ))
    return resources


def _find_loops(users: list) -> list[str]:
    manager_of = {user.id: user.reports_to for user in users if user.reports_to}
    loops, reported = [], set()
    for start in manager_of:
        path, current = [], start
        while current in manager_of and current not in path:
            path.append(current)
            current = manager_of[current]
        if current in path:
            loop = path[path.index(current):]
            key = frozenset(loop)
            if key not in reported:
                reported.add(key)
                loops.append("the reporting chain loops: " + " -> ".join(loop + [loop[0]]))
    return loops


def parse_spec(data) -> OrganisationSpec:
    """Checks an organisation file and turns it into domain objects. Raises SpecError listing every problem."""
    if not isinstance(data, dict):
        raise SpecError(["the file must contain a JSON object with 'users' and/or 'resources'"])
    problems: list[str] = []
    unknown = sorted(set(data) - {"users", "resources"})
    if unknown:
        problems.append(f"unknown top-level keys: {unknown}")
    raw_users = data.get("users", [])
    raw_resources = data.get("resources", [])
    if not isinstance(raw_users, list):
        problems.append("users: must be a list")
        raw_users = []
    if not isinstance(raw_resources, list):
        problems.append("resources: must be a list")
        raw_resources = []

    users, admin_ids = _parse_users(raw_users, problems)
    resources = _parse_resources(raw_resources, problems)
    problems.extend(_find_loops(users))
    if problems:
        raise SpecError(problems)
    return OrganisationSpec(users=users, resources=resources, admin_ids=frozenset(admin_ids))


def generate_password(length: int = 20) -> str:
    """A random password with lower and upper case letters, digits and a symbol, and no look-alike characters."""
    if length < 12:
        raise ValueError("a generated password must be at least 12 characters long")
    groups = [_LOWER, _UPPER, _DIGITS, _SYMBOLS]
    characters = [secrets.choice(group) for group in groups]
    pool = "".join(groups)
    characters += [secrets.choice(pool) for _ in range(length - len(characters))]
    secrets.SystemRandom().shuffle(characters)
    return "".join(characters)


def existing_user_ids(session_factory) -> set:
    session = session_factory()
    try:
        return set(session.scalars(select(UserModel.id)))
    finally:
        session.close()


def existing_resource_ids(session_factory) -> set:
    session = session_factory()
    try:
        return set(session.scalars(select(ResourceModel.id)))
    finally:
        session.close()


def admin_count(session_factory) -> int:
    session = session_factory()
    try:
        return session.scalar(select(func.count()).select_from(UserModel).where(UserModel.api_role == ROLE_ADMIN)) or 0
    finally:
        session.close()


def apply_spec(spec: OrganisationSpec, *, session_factory, auth_service, passwords: Optional[dict] = None) -> ProvisionResult:
    """
    Adds what is new. Anyone or anything that already exists is left exactly as it is (an existing user is not
    promoted by the file). Everything is checked before anything is written.
    """
    passwords = dict(passwords or {})
    have_users = existing_user_ids(session_factory)
    have_resources = existing_resource_ids(session_factory)
    known = have_users | {user.id for user in spec.users}

    problems = [
        f"users: '{user.id}' reports to '{user.reports_to}', who does not exist"
        for user in spec.users if user.reports_to and user.reports_to not in known
    ]
    problems += [f"passwords: '{user_id}' is not a user" for user_id in passwords if user_id not in known]
    if problems:
        raise SpecError(problems)

    new_users = [user for user in spec.users if user.id not in have_users]
    new_resources = [resource for resource in spec.resources if resource.id not in have_resources]
    if new_users or new_resources:
        with session_scope(session_factory) as session:
            seed_database(session, users=new_users, resources=new_resources)

    created = {user.id for user in new_users}
    admins_set = []
    for user_id in sorted(spec.admin_ids):
        if user_id in created:
            auth_service.set_role(user_id, ROLE_ADMIN)
            admins_set.append(user_id)

    passwords_set = []
    for user_id, password in passwords.items():
        auth_service.set_password(user_id, password)
        passwords_set.append(user_id)

    warnings = []
    if admin_count(session_factory) == 0:
        warnings.append(
            "No administrator exists yet, so nobody can use the administration pages. "
            "Make one with: python manage.py init-admin ...   or   python manage.py set-role USER_ID admin"
        )
    return ProvisionResult(
        users_created=[user.id for user in new_users],
        users_skipped=[user.id for user in spec.users if user.id in have_users],
        resources_created=[resource.id for resource in new_resources],
        resources_skipped=[resource.id for resource in spec.resources if resource.id in have_resources],
        admins_set=admins_set,
        passwords_set=passwords_set,
        warnings=warnings,
    )