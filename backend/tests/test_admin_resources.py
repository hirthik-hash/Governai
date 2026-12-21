# backend/tests/test_admin_resources.py

"""Phase 9: the administration routes for resources, and the activity log."""

import json

import pytest

from tests.admin_support import ORDINARY, AdminApp, person, resource


@pytest.fixture(scope="module")
def shared():
    return AdminApp()


@pytest.fixture
def app():
    return AdminApp()


def ask_for_the_test_handbook(app):
    return app.call("POST", "/requests", user=ORDINARY, json={"resource_name": "Test Handbook X"}).json()["status"]


def test_it_lists_the_resources_with_their_required_clearance(shared):
    response = shared.call("GET", "/admin/resources")
    body = response.json()
    by_id = {r["id"]: r for r in body["resources"]}

    assert response.status_code == 200
    assert body["count"] == len(body["resources"]) >= 7
    assert by_id["resource-001"]["sensitivity"] == "public" and by_id["resource-001"]["required_clearance"] == 0
    assert by_id["resource-003"]["sensitivity"] == "restricted" and by_id["resource-003"]["required_clearance"] == 3


def test_a_new_resource_can_be_requested_by_name_at_once(app):
    response = app.call("POST", "/admin/resources", json=resource())

    assert response.status_code == 201, response.text
    assert response.json()["required_clearance"] == 0
    assert ask_for_the_test_handbook(app) == "granted"


def test_a_duplicate_id_is_refused(app):
    assert app.call("POST", "/admin/resources", json=resource("resource-001")).status_code == 409


def test_an_unknown_sensitivity_is_refused(app):
    assert app.call("POST", "/admin/resources", json=resource(sensitivity="secret")).status_code == 422


def test_a_bad_id_is_refused(app):
    assert app.call("POST", "/admin/resources", json=resource("has space")).status_code == 422


def test_editing_the_sensitivity_changes_the_next_decision(app):
    app.call("POST", "/admin/resources", json=resource())
    assert ask_for_the_test_handbook(app) == "granted"

    response = app.call("PATCH", "/admin/resources/t-res-1", json={"sensitivity": "top_secret"})

    assert response.status_code == 200
    assert (response.json()["sensitivity"], response.json()["required_clearance"]) == ("top_secret", 5)
    assert ask_for_the_test_handbook(app) != "granted"


def test_an_edit_is_logged_with_before_and_after(app):
    app.call("POST", "/admin/resources", json=resource())

    app.call("PATCH", "/admin/resources/t-res-1", json={"name": "Renamed Handbook", "sensitivity": "internal"})
    newest = app.activity()["items"][0]

    assert (newest["action"], newest["target_id"]) == ("resource_edited", "t-res-1")
    assert newest["details"]["changes"]["sensitivity"] == ["public", "internal"]
    assert newest["details"]["changes"]["name"] == ["Test Handbook X", "Renamed Handbook"]


def test_an_edit_that_changes_nothing_is_not_logged(app):
    app.call("POST", "/admin/resources", json=resource())
    before = app.activity()["count"]

    response = app.call("PATCH", "/admin/resources/t-res-1", json={"name": "Test Handbook X"})

    assert response.status_code == 200
    assert app.activity()["count"] == before


def test_an_empty_edit_is_refused(app):
    assert app.call("PATCH", "/admin/resources/resource-001", json={}).status_code == 422


def test_an_unknown_resource_is_404(app):
    assert app.call("PATCH", "/admin/resources/nothing-here", json={"name": "X"}).status_code == 404


def test_unknown_fields_are_refused(app):
    assert app.call("PATCH", "/admin/resources/resource-001", json={"owner": "me"}).status_code == 422


def test_the_activity_log_is_newest_first_and_pages(app):
    for user_id in ("t-a1", "t-a2", "t-a3"):
        assert app.call("POST", "/admin/users", json=person(user_id)).status_code == 201

    first_page = app.activity(limit=2)
    second_page = app.activity(limit=2, offset=2)

    assert first_page["count"] == 3
    assert [item["target_id"] for item in first_page["items"]] == ["t-a3", "t-a2"]
    assert [item["target_id"] for item in second_page["items"]] == ["t-a1"]
    assert "password" not in json.dumps(first_page).lower()


def test_the_activity_log_can_be_filtered_by_what_was_changed(app):
    app.call("POST", "/admin/users", json=person("t-a1"))
    app.call("POST", "/admin/users", json=person("t-a2"))

    only_first = app.activity(target_id="t-a1")

    assert only_first["count"] == 1
    assert only_first["items"][0]["target_id"] == "t-a1"