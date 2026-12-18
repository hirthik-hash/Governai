# backend/tests/test_manage_cli.py

"""Phase 8: the manage.py commands, run in-process against a real database-backed runtime."""

import io
import json
import re

import pytest

import manage
from tests.provisioning_support import api_role_of, base_org, make_runtime

GOOD_PASSWORD = "Correct-Horse-Battery-9"


@pytest.fixture
def runtime():
    return make_runtime()


def run(runtime, *args, stdin=""):
    return manage.main(list(args), runtime=runtime, stdin=io.StringIO(stdin))


def passwords_in(output):
    return dict(re.findall(r"(?m)^\s*(\S+)\s{2,}(\S+)\s*$", output))


def shown_password(output, user_id):
    match = re.search(rf"Password for {re.escape(user_id)} \(shown once\): (\S+)", output)
    assert match, output
    return match.group(1)


def test_provision_reads_a_file(runtime, tmp_path, capsys):
    path = tmp_path / "org.json"
    path.write_text(json.dumps(base_org()), encoding="utf-8")

    code = run(runtime, "provision", str(path))
    out = capsys.readouterr().out

    assert code == 0
    assert "Users created: 3" in out
    assert "Resources created: 1" in out
    assert "Administrators set: 1" in out


def test_provision_reads_standard_input(runtime, capsys):
    code = run(runtime, "provision", "-", stdin=json.dumps(base_org()))

    assert code == 0
    assert "Users created: 3" in capsys.readouterr().out


def test_provision_can_generate_passwords_and_they_work(runtime, capsys):
    code = run(runtime, "provision", "-", "--generate-passwords", stdin=json.dumps(base_org()))
    shown = passwords_in(capsys.readouterr().out)

    assert code == 0
    assert set(shown) == {"ada", "ben", "chloe"}
    for user_id, password in shown.items():
        assert runtime.auth_service.login(user_id, password) is not None


def test_provision_twice_reports_nothing_new(runtime, capsys):
    run(runtime, "provision", "-", stdin=json.dumps(base_org()))
    capsys.readouterr()

    code = run(runtime, "provision", "-", stdin=json.dumps(base_org()))
    out = capsys.readouterr().out

    assert code == 0
    assert "Users created: 0" in out
    assert "already present, left unchanged: 3" in out


def test_invalid_json_is_refused(runtime, capsys):
    code = run(runtime, "provision", "-", stdin="{not json")

    assert code == 2
    assert "not valid JSON" in capsys.readouterr().err


def test_an_invalid_file_lists_every_problem(runtime, capsys):
    data = base_org()
    data["users"][0]["clearance_level"] = 9
    data["resources"][0]["sensitivity"] = "secret"

    code = run(runtime, "provision", "-", stdin=json.dumps(data))
    err = capsys.readouterr().err

    assert code == 2
    assert "clearance_level" in err and "sensitivity" in err


def test_init_admin_creates_an_administrator_with_a_prompted_password(runtime, monkeypatch):
    monkeypatch.setattr(manage, "ask_new_password", lambda: GOOD_PASSWORD)

    code = run(runtime, "init-admin", "--id", "root", "--name", "Root Admin", "--department", "security", "--role", "Administrator")

    assert code == 0
    assert api_role_of(runtime, "root") == "admin"
    assert runtime.auth_service.login("root", GOOD_PASSWORD) is not None


def test_init_admin_can_generate_the_password(runtime, capsys):
    code = run(runtime, "init-admin", "--id", "root", "--name", "Root Admin", "--department", "security",
               "--role", "Administrator", "--generate")
    password = shown_password(capsys.readouterr().out, "root")

    assert code == 0
    assert runtime.auth_service.login("root", password) is not None


def test_init_admin_refuses_an_id_that_exists(runtime, capsys):
    arguments = ("init-admin", "--id", "root", "--name", "Root Admin", "--department", "security", "--role", "Administrator", "--generate")
    run(runtime, *arguments)
    capsys.readouterr()

    code = run(runtime, *arguments)

    assert code == 1
    assert "already exists" in capsys.readouterr().err


def test_set_password_can_generate_one(runtime, capsys):
    run(runtime, "provision", "-", stdin=json.dumps(base_org()))
    capsys.readouterr()

    code = run(runtime, "set-password", "ben", "--generate")
    password = shown_password(capsys.readouterr().out, "ben")

    assert code == 0
    assert runtime.auth_service.login("ben", password) is not None


def test_set_password_for_an_unknown_user_fails(runtime, capsys):
    code = run(runtime, "set-password", "ghost", "--generate")

    assert code == 1
    assert "no user" in capsys.readouterr().err


def test_set_password_asks_twice_and_refuses_a_mismatch(runtime, monkeypatch, capsys):
    run(runtime, "provision", "-", stdin=json.dumps(base_org()))
    capsys.readouterr()
    answers = iter(["a-long-password-1", "a-different-password-2"])
    monkeypatch.setattr(manage.getpass, "getpass", lambda prompt="": next(answers))

    code = run(runtime, "set-password", "ben")

    assert code == 1
    assert "differ" in capsys.readouterr().err


def test_set_role_promotes_and_demotes(runtime):
    run(runtime, "provision", "-", stdin=json.dumps(base_org()))

    assert run(runtime, "set-role", "ben", "admin") == 0
    assert api_role_of(runtime, "ben") == "admin"
    assert run(runtime, "set-role", "ben", "user") == 0
    assert api_role_of(runtime, "ben") == "user"


def test_list_users_shows_roles_and_sign_in_status_but_no_hashes(runtime, capsys):
    run(runtime, "provision", "-", stdin=json.dumps(base_org()))
    run(runtime, "set-password", "ada", "--generate")
    capsys.readouterr()

    code = run(runtime, "list-users")
    out = capsys.readouterr().out
    rows = {
        line.split()[0]: re.split(r"\s{2,}", line.strip())
        for line in out.splitlines() if line.strip() and line.split()[0] in {"ada", "ben", "chloe"}
    }

    assert code == 0
    assert rows["ada"][5] == "yes" and rows["ada"][-1] == "yes"      # administrator, can sign in
    assert rows["chloe"][5] == "no" and rows["chloe"][-1] == "no"    # ordinary user, no password yet
    assert "$argon2" not in out


def test_the_database_address_is_shown_without_its_password():
    shown = manage.describe_database("postgresql://app:secret@db.example/governai")

    assert "secret" not in shown
    assert "db.example" in shown