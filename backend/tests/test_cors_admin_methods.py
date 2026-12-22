# backend/tests/test_cors_admin_methods.py

"""Phase 9: the browser may use PATCH and PUT across origins (development and the end-to-end tests run cross-origin)."""

import pytest

from tests.admin_support import AdminApp


@pytest.fixture(scope="module")
def app():
    return AdminApp()


@pytest.mark.parametrize("method", ["PATCH", "PUT"])
def test_the_preflight_for_the_administration_routes_allows_the_method(app, method):
    response = app.client.options(
        "/admin/users/user-001",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )

    assert response.status_code == 200
    assert method in response.headers["access-control-allow-methods"]