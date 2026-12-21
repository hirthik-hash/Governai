# backend/tests/test_admin_people.py

"""Phase 9: the administration routes for people - access, reading, adding, editing, roles and password resets."""

import json

import pytest

from tests.admin_support import ADMIN, DEMO_PASSWORD, GOOD_PASSWORD, ORDINARY, AdminApp, person, resource

ROUTES = [
    ("GET", "/admin/users", None),
    ("POST", "/admin/users", person()),
    ("PATCH", "/admin/users/user-001", {"name": "Someone"}),
    ("PUT", "/admin/users/user-001/role", {"role": "admin"}),
    ("POST", "/admin/users/user-001/password", {}),
    ("GET", "/admin/resources", None),
    ("POST", "/admin/resources", resource()),
    ("PATCH", "/admin/resources/resource-001", {"name": "Something"}),
    ("GET", "/admin/activity", None),
]
USER_KEYS = {"id", "name", "department", "role", "clearance_level", "is_blacklisted", "reports_to", "api_role", "can_sign_in"}


@pytest.fixture(scope="module")
def shared():
    return AdminApp()


@pytest.fixture
def app():
    return AdminApp()


class TestAccess:

    @pytest.mark.parametrize("method,url,body", ROUTES)
    def test_without_a_token_every_admin_route_is_401(self, shared, method, url, body):
        assert shared.call(method, url, user=None, json=body).status_code == 401

    @pytest.mark.parametrize("method,url,body", ROUTES)
    def test_an_ordinary_user_is_refused_everywhere(self, shared, method, url, body):
        assert shared.call(method, url, user=ORDINARY, json=body).status_code == 403


class TestReading:

    def test_it_lists_everyone_without_any_secret(self, shared):
        response = shared.call("GET", "/admin/users")
        body = response.json()

        assert response.status_code == 200
        assert body["count"] == len(body["users"]) == 24
        assert set(body["users"][0]) == USER_KEYS
        assert "argon2" not in response.text
        assert "password" not in response.text.lower()

    def test_only_the_ciso_is_an_administrator_and_everyone_can_sign_in(self, shared):
        users = shared.call("GET", "/admin/users").json()["users"]

        assert [u["id"] for u in users if u["api_role"] == "admin"] == [ADMIN]
        assert all(u["can_sign_in"] for u in users)


class TestCreating:

    def test_a_person_added_with_a_generated_password_can_sign_in(self, app):
        response = app.call("POST", "/admin/users", json=person())
        body = response.json()

        assert response.status_code == 201, response.text
        assert body["generated_password"] and len(body["generated_password"]) >= 12
        assert body["user"]["id"] == "t-ada" and body["user"]["can_sign_in"] is True and body["user"]["api_role"] == "user"
        assert app.login("t-ada", body["generated_password"]).status_code == 200
        listed = {u["id"]: u for u in app.call("GET", "/admin/users").json()["users"]}
        assert listed["t-ada"]["clearance_level"] == 1

    def test_a_chosen_password_is_used_and_not_echoed_back(self, app):
        response = app.call("POST", "/admin/users", json=person(password=GOOD_PASSWORD))

        assert response.status_code == 201
        assert response.json()["generated_password"] is None
        assert GOOD_PASSWORD not in response.text
        assert app.login("t-ada", GOOD_PASSWORD).status_code == 200

    def test_a_new_administrator_can_use_the_admin_routes_at_once(self, app):
        response = app.call("POST", "/admin/users", json=person(admin=True, password=GOOD_PASSWORD))

        assert response.json()["user"]["api_role"] == "admin"
        assert app.call("GET", "/admin/users", user="t-ada", password=GOOD_PASSWORD).status_code == 200

    def test_a_duplicate_id_is_refused(self, app):
        assert app.call("POST", "/admin/users", json=person("user-001")).status_code == 409

    def test_an_unknown_approver_is_refused(self, app):
        response = app.call("POST", "/admin/users", json=person(reports_to="nobody"))

        assert response.status_code == 422
        assert "nobody" in response.text

    def test_a_clearance_outside_0_to_5_is_refused(self, app):
        assert app.call("POST", "/admin/users", json=person(clearance_level=9)).status_code == 422

    def test_a_weak_password_is_refused_and_nobody_is_created(self, app):
        response = app.call("POST", "/admin/users", json=person(password="short"))
        ids = [u["id"] for u in app.call("GET", "/admin/users").json()["users"]]

        assert response.status_code == 422
        assert "t-ada" not in ids

    def test_unknown_fields_are_refused(self, app):
        assert app.call("POST", "/admin/users", json=person(salary=5)).status_code == 422

    def test_creating_a_person_is_logged_without_any_secret(self, app):
        created = app.call("POST", "/admin/users", json=person()).json()
        log = app.activity()
        newest = log["items"][0]

        assert (newest["action"], newest["actor_user_id"], newest["target_id"]) == ("user_created", ADMIN, "t-ada")
        text = json.dumps(log)
        assert created["generated_password"] not in text and "argon2" not in text


class TestEditing:

    def test_an_edit_changes_the_person_and_the_list_shows_it(self, app):
        response = app.call("PATCH", "/admin/users/user-001", json={"clearance_level": 2, "department": "security"})
        listed = {u["id"]: u for u in app.call("GET", "/admin/users").json()["users"]}

        assert response.status_code == 200
        assert (response.json()["clearance_level"], response.json()["department"]) == (2, "security")
        assert (listed["user-001"]["clearance_level"], listed["user-001"]["department"]) == (2, "security")

    def test_an_edit_is_logged_with_before_and_after(self, app):
        app.call("PATCH", "/admin/users/user-001", json={"clearance_level": 2})
        newest = app.activity()["items"][0]

        assert (newest["action"], newest["target_id"]) == ("user_edited", "user-001")
        assert newest["details"]["changes"]["clearance_level"] == [1, 2]

    def test_an_edit_that_changes_nothing_is_not_logged(self, app):
        before = app.activity()["count"]

        response = app.call("PATCH", "/admin/users/user-001", json={"name": "Alex Chen"})

        assert response.status_code == 200
        assert app.activity()["count"] == before

    def test_an_empty_edit_is_refused(self, app):
        assert app.call("PATCH", "/admin/users/user-001", json={}).status_code == 422

    def test_an_unknown_person_is_404(self, app):
        assert app.call("PATCH", "/admin/users/nobody", json={"name": "X"}).status_code == 404

    def test_a_reporting_loop_is_refused(self, app):
        response = app.call("PATCH", "/admin/users/user-002", json={"reports_to": "user-001"})   # user-001 already reports to user-002

        assert response.status_code == 422
        assert "loop" in response.text

    def test_an_unknown_approver_is_refused(self, app):
        response = app.call("PATCH", "/admin/users/user-001", json={"reports_to": "nobody"})

        assert response.status_code == 422
        assert "nobody" in response.text

    def test_the_approver_can_be_cleared(self, app):
        response = app.call("PATCH", "/admin/users/user-001", json={"reports_to": ""})

        assert response.status_code == 200
        assert response.json()["reports_to"] == ""

    def test_blocking_a_person_takes_effect_on_their_next_request(self, app):
        ask = {"resource_name": "Employee Handbook"}
        assert app.call("POST", "/requests", user=ORDINARY, json=ask).json()["status"] == "granted"

        assert app.call("PATCH", "/admin/users/user-001", json={"is_blacklisted": True}).status_code == 200
        assert app.call("POST", "/requests", user=ORDINARY, json=ask).json()["status"] == "denied"

        assert app.call("PATCH", "/admin/users/user-001", json={"is_blacklisted": False}).status_code == 200
        assert app.call("POST", "/requests", user=ORDINARY, json=ask).json()["status"] == "granted"

    def test_an_administrator_cannot_block_themselves(self, app):
        assert app.call("PATCH", f"/admin/users/{ADMIN}", json={"is_blacklisted": True}).status_code == 409

    def test_a_clearance_outside_0_to_5_is_refused(self, app):
        assert app.call("PATCH", "/admin/users/user-001", json={"clearance_level": 6}).status_code == 422


class TestRoles:

    def test_a_promoted_person_can_use_the_admin_routes_at_once(self, app):
        response = app.call("PUT", "/admin/users/user-001/role", json={"role": "admin"})

        assert response.status_code == 200
        assert response.json()["api_role"] == "admin"
        assert app.call("GET", "/admin/users", user=ORDINARY).status_code == 200

    def test_a_demoted_person_loses_access_at_once(self, app):
        app.call("PUT", "/admin/users/user-001/role", json={"role": "admin"})

        app.call("PUT", "/admin/users/user-001/role", json={"role": "user"})

        assert app.call("GET", "/admin/users", user=ORDINARY).status_code == 403

    def test_nobody_can_change_their_own_role(self, app):
        response = app.call("PUT", f"/admin/users/{ADMIN}/role", json={"role": "user"})

        assert response.status_code == 409
        assert app.call("GET", "/admin/users").status_code == 200

    def test_an_unknown_role_is_refused(self, app):
        assert app.call("PUT", "/admin/users/user-001/role", json={"role": "root"}).status_code == 422

    def test_a_role_change_is_logged(self, app):
        app.call("PUT", "/admin/users/user-001/role", json={"role": "admin"})
        newest = app.activity()["items"][0]

        assert newest["action"] == "role_changed"
        assert newest["details"]["changes"]["api_role"] == ["user", "admin"]


class TestPasswordReset:

    def test_a_generated_reset_replaces_the_old_password(self, app):
        response = app.call("POST", "/admin/users/user-001/password", json={})
        new_password = response.json()["generated_password"]

        assert response.status_code == 200 and new_password
        assert app.login("user-001", DEMO_PASSWORD).status_code == 401
        assert app.login("user-001", new_password).status_code == 200

    def test_a_weak_chosen_password_is_refused_and_the_old_one_still_works(self, app):
        response = app.call("POST", "/admin/users/user-001/password", json={"password": "short"})

        assert response.status_code == 422
        assert app.login("user-001", DEMO_PASSWORD).status_code == 200

    def test_resetting_an_unknown_person_is_404(self, app):
        assert app.call("POST", "/admin/users/nobody/password", json={}).status_code == 404

    def test_a_reset_is_logged_without_the_password(self, app):
        new_password = app.call("POST", "/admin/users/user-001/password", json={}).json()["generated_password"]
        log = app.activity()

        assert log["items"][0]["action"] == "password_reset"
        assert new_password not in json.dumps(log)