# backend/tests/test_change_password.py

"""Phase 9: POST /auth/change-password - a signed-in person changes their own password."""

import json

import pytest

from tests.admin_support import DEMO_PASSWORD, GOOD_PASSWORD, ORDINARY, AdminApp
from tests.api_harness import ApiHarness, PASSWORD as HARNESS_PASSWORD


@pytest.fixture
def app():
    return AdminApp()


def change(app, current=DEMO_PASSWORD, new=GOOD_PASSWORD, user=ORDINARY, password=DEMO_PASSWORD):
    """One change attempt by a person who signs in fresh for it."""
    return app.call("POST", "/auth/change-password", user=user, password=password,
                    json={"current_password": current, "new_password": new})


def change_with(app, headers, current, new=GOOD_PASSWORD):
    """
    One change attempt with an EXISTING token. A fresh sign-in would clear the failure count (a successful
    sign-in resets it), so the lockout tests must reuse one token, as someone holding a stolen token has to.
    """
    return app.client.post("/auth/change-password", headers=headers,
                           json={"current_password": current, "new_password": new})


def test_the_new_password_works_and_the_old_one_does_not(app):
    response = change(app)

    assert response.status_code == 200
    assert app.login(ORDINARY, GOOD_PASSWORD).status_code == 200
    assert app.login(ORDINARY, DEMO_PASSWORD).status_code == 401


def test_a_wrong_current_password_is_refused_and_nothing_changes(app):
    response = change(app, current="not-the-password-1")

    assert response.status_code == 400
    assert app.login(ORDINARY, DEMO_PASSWORD).status_code == 200


def test_a_weak_new_password_is_refused(app):
    response = change(app, new="short")

    assert response.status_code == 422
    assert app.login(ORDINARY, DEMO_PASSWORD).status_code == 200


def test_the_new_password_must_differ_from_the_current_one(app):
    assert change(app, new=DEMO_PASSWORD).status_code == 422


def test_it_needs_a_sign_in(app):
    response = app.call("POST", "/auth/change-password", user=None,
                        json={"current_password": DEMO_PASSWORD, "new_password": GOOD_PASSWORD})

    assert response.status_code == 401


def test_repeated_wrong_current_passwords_hit_the_sign_in_lockout(app):
    headers = app.headers(ORDINARY)

    codes = [change_with(app, headers, f"wrong-password-{n}").status_code for n in range(6)]

    assert codes == [400, 400, 400, 400, 400, 429]


def test_a_successful_change_clears_the_failure_count(app):
    headers = app.headers(ORDINARY)
    assert [change_with(app, headers, "wrong-password-x").status_code for _ in range(4)] == [400] * 4

    assert change_with(app, headers, DEMO_PASSWORD).status_code == 200    # the right current password

    # Had the four earlier failures survived, the second of these would already be refused.
    assert [change_with(app, headers, "wrong-password-y", new="another-new-password-2").status_code for _ in range(5)] == [400] * 5
    assert change_with(app, headers, "wrong-password-z").status_code == 429


def test_a_change_is_logged_for_administrators_without_any_password(app):
    change(app)
    log = app.activity()

    assert (log["items"][0]["action"], log["items"][0]["actor_user_id"]) == ("password_changed", ORDINARY)
    assert GOOD_PASSWORD not in json.dumps(log) and DEMO_PASSWORD not in json.dumps(log)


def test_it_works_on_an_app_without_a_database():
    harness = ApiHarness()
    user = harness.as_user(ORDINARY)

    response = user.post("/auth/change-password", json={"current_password": HARNESS_PASSWORD, "new_password": "a-brand-new-password-1"})

    assert response.status_code == 200
    assert harness.auth.login(ORDINARY, "a-brand-new-password-1") is not None