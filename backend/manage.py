# backend/manage.py

"""
Administration commands for a GovernAI backend (Phase 8).

A production backend starts with nobody in it. Use these commands to create the first people, give them
passwords and look after them. From backend/ (or, in Docker: docker compose exec backend python manage.py ...):

    python manage.py provision FILE [--generate-passwords]   add the people and resources in an organisation file
                                                             (FILE may be - to read standard input)
    python manage.py init-admin --id ID --name NAME --department DEPT --role ROLE [--clearance N] [--generate]
    python manage.py set-password USER_ID [--generate]
    python manage.py set-role USER_ID user|admin
    python manage.py list-users

It works on the database named by DATABASE_URL (the same settings the backend uses) and may run while the backend
is running. Passwords are asked for without echo, or generated and shown once; they are never stored in readable
form and never read from a file. See provisioning.py for the organisation file format.
"""

import argparse
import getpass
import json
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Sequence

from sqlalchemy import select

from database.models import UserModel
from provisioning import SpecError, apply_spec, existing_user_ids, generate_password, parse_spec


class CommandError(Exception):
    """Something that was asked for cannot be done. The message says why."""


@dataclass
class Runtime:
    session_factory: object
    auth_service: object
    credentials: object
    description: str


def describe_database(url: str) -> str:
    """The database address with any password hidden."""
    from sqlalchemy.engine import make_url
    return make_url(url).render_as_string(hide_password=True)


def build_runtime() -> Runtime:
    from auth.passwords import PasswordService
    from auth.service import AuthService
    from auth.tokens import TokenService
    from core.config import settings
    from database.credentials import DatabaseCredentialStore
    from database.directory import DatabaseDirectory
    from database.roles import DatabaseRoleStore
    from database.session import init_db, make_engine, make_session_factory

    engine = make_engine(settings.database_url, settings.sqlite_journal_mode, settings.sqlite_synchronous)
    init_db(engine)
    session_factory = make_session_factory(engine)
    credentials = DatabaseCredentialStore(session_factory)
    auth_service = AuthService(
        credentials=credentials,
        directory=DatabaseDirectory(session_factory),
        passwords=PasswordService(),
        tokens=TokenService(settings.jwt_secret_key, expiry_minutes=settings.jwt_expiry_minutes),
        roles=DatabaseRoleStore(session_factory),
    )
    return Runtime(session_factory, auth_service, credentials, describe_database(settings.database_url))


def ask_new_password() -> str:
    first = getpass.getpass("New password: ")
    second = getpass.getpass("Repeat it: ")
    if first != second:
        raise CommandError("the two entries differ")
    return first


def _line(label: str, items: list) -> str:
    return f"{label}: {len(items)}" + (f" ({', '.join(items)})" if items else "")


def _print_passwords(passwords: dict) -> None:
    print("\nGenerated passwords. They are shown once and are not stored anywhere in readable form: write them down now.")
    width = max(len(user_id) for user_id in passwords)
    for user_id, password in passwords.items():
        print(f"  {user_id:<{width}}  {password}")


def cmd_provision(args, runtime: Runtime, stdin) -> int:
    text = stdin.read() if args.file == "-" else Path(args.file).read_text(encoding="utf-8")
    try:
        data = json.loads(text)
    except json.JSONDecodeError as error:
        raise SpecError([f"the file is not valid JSON: {error}"])
    spec = parse_spec(data)

    existing = existing_user_ids(runtime.session_factory)
    new_ids = [user.id for user in spec.users if user.id not in existing]
    passwords = {user_id: generate_password() for user_id in new_ids} if args.generate_passwords else {}
    result = apply_spec(spec, session_factory=runtime.session_factory, auth_service=runtime.auth_service, passwords=passwords)

    print(f"Database: {runtime.description}")
    print(_line("Users created", result.users_created))
    print(_line("Users already present, left unchanged", result.users_skipped))
    print(_line("Resources created", result.resources_created))
    print(_line("Resources already present, left unchanged", result.resources_skipped))
    print(_line("Administrators set", result.admins_set))
    for warning in result.warnings:
        print(f"Warning: {warning}")
    if passwords:
        _print_passwords(passwords)
    elif result.users_created:
        print("\nThese people cannot sign in yet. Give each a password with: python manage.py set-password USER_ID")
    return 0


def cmd_init_admin(args, runtime: Runtime, stdin) -> int:
    person = {
        "id": args.id, "name": args.name, "department": args.department, "role": args.role,
        "clearance_level": args.clearance, "admin": True,
    }
    if args.reports_to:
        person["reports_to"] = args.reports_to
    spec = parse_spec({"users": [person]})
    if args.id in existing_user_ids(runtime.session_factory):
        raise CommandError(f"user '{args.id}' already exists")
    password = generate_password() if args.generate else ask_new_password()
    apply_spec(spec, session_factory=runtime.session_factory, auth_service=runtime.auth_service, passwords={args.id: password})
    print(f"Database: {runtime.description}")
    print(f"Created administrator {args.id}.")
    if args.generate:
        print(f"Password for {args.id} (shown once): {password}")
    return 0


def _require_user(runtime: Runtime, user_id: str) -> None:
    if user_id not in existing_user_ids(runtime.session_factory):
        raise CommandError(f"no user '{user_id}'")


def cmd_set_password(args, runtime: Runtime, stdin) -> int:
    _require_user(runtime, args.user_id)
    password = generate_password() if args.generate else ask_new_password()
    runtime.auth_service.set_password(args.user_id, password)
    print(f"Password set for {args.user_id}.")
    if args.generate:
        print(f"Password for {args.user_id} (shown once): {password}")
    return 0


def cmd_set_role(args, runtime: Runtime, stdin) -> int:
    _require_user(runtime, args.user_id)
    runtime.auth_service.set_role(args.user_id, args.role)
    print(f"{args.user_id} is now '{args.role}'.")
    return 0


def cmd_list_users(args, runtime: Runtime, stdin) -> int:
    session = runtime.session_factory()
    try:
        rows = [
            (u.id, u.name, u.department, u.role, str(u.clearance_level), u.api_role == "admin", bool(u.is_blacklisted))
            for u in session.scalars(select(UserModel).order_by(UserModel.id))
        ]
    finally:
        session.close()
    table = [["ID", "NAME", "DEPARTMENT", "ROLE", "CLEARANCE", "ADMIN", "BLACKLISTED", "CAN SIGN IN"]]
    for user_id, name, department, role, clearance, admin, blacklisted in rows:
        can_sign_in = runtime.credentials.get_password_hash(user_id) is not None
        table.append([
            user_id, name, department, role, clearance,
            "yes" if admin else "no", "yes" if blacklisted else "no", "yes" if can_sign_in else "no",
        ])
    widths = [max(len(row[column]) for row in table) for column in range(len(table[0]))]
    for row in table:
        print("  ".join(cell.ljust(widths[column]) for column, cell in enumerate(row)).rstrip())
    print(f"\n{len(rows)} user(s)")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="manage.py", description="GovernAI administration commands")
    commands = parser.add_subparsers(dest="command", required=True)

    provision = commands.add_parser("provision", help="add the people and resources in an organisation file")
    provision.add_argument("file", help="the organisation file (JSON), or - for standard input")
    provision.add_argument("--generate-passwords", action="store_true", help="give each new person a generated password, shown once")
    provision.set_defaults(handler=cmd_provision)

    init_admin = commands.add_parser("init-admin", help="create an administrator")
    init_admin.add_argument("--id", required=True)
    init_admin.add_argument("--name", required=True)
    init_admin.add_argument("--department", required=True)
    init_admin.add_argument("--role", required=True, help="the job title, for example Administrator")
    init_admin.add_argument("--clearance", type=int, default=5, help="0 to 5 (default 5)")
    init_admin.add_argument("--reports-to", default="", help="the approver's user id, if any")
    init_admin.add_argument("--generate", action="store_true", help="generate the password instead of asking for it")
    init_admin.set_defaults(handler=cmd_init_admin)

    set_password = commands.add_parser("set-password", help="set a person's password")
    set_password.add_argument("user_id")
    set_password.add_argument("--generate", action="store_true", help="generate the password instead of asking for it")
    set_password.set_defaults(handler=cmd_set_password)

    set_role = commands.add_parser("set-role", help="make a person an administrator, or an ordinary user")
    set_role.add_argument("user_id")
    set_role.add_argument("role", choices=["user", "admin"])
    set_role.set_defaults(handler=cmd_set_role)

    list_users = commands.add_parser("list-users", help="show who exists")
    list_users.set_defaults(handler=cmd_list_users)
    return parser


def main(argv: Optional[Sequence[str]] = None, runtime: Optional[Runtime] = None, stdin=None) -> int:
    args = build_parser().parse_args(argv)
    try:
        if runtime is None:
            runtime = build_runtime()
        return args.handler(args, runtime, stdin if stdin is not None else sys.stdin)
    except SpecError as error:
        print("These problems stop the change:", file=sys.stderr)
        for problem in error.problems:
            print(f"  - {problem}", file=sys.stderr)
        return 2
    except CommandError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("cancelled", file=sys.stderr)
        return 130
    except Exception as error:
        print(f"error: {type(error).__name__}: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())