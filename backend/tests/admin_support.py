# backend/tests/admin_support.py

"""Helpers for the administration tests: a real database-backed app (demo users, in-memory SQLite, fake Redis)."""

import fakeredis
from fastapi.testclient import TestClient

from api.bootstrap import build_app
from auth.passwords import PasswordService
from core.config import Settings

FAST = PasswordService(time_cost=1, memory_cost=8, parallelism=1)
DEMO_PASSWORD = "Demo-Passw0rd-Change-Me"
ADMIN = "user-007"
ORDINARY = "user-001"
GOOD_PASSWORD = "Correct-Horse-Battery-9"


class AdminApp:

    def __init__(self):
        settings = Settings(_env_file=None, database_url="sqlite://", jwt_secret_key="p" * 48)
        redis_client = fakeredis.FakeStrictRedis(decode_responses=True)
        self.client = TestClient(build_app(settings, passwords=FAST, redis_client=redis_client))

    def login(self, user_id, password=DEMO_PASSWORD):
        return self.client.post("/auth/login", json={"user_id": user_id, "password": password})

    def headers(self, user_id, password=DEMO_PASSWORD):
        response = self.login(user_id, password)
        assert response.status_code == 200, response.text
        return {"Authorization": f"Bearer {response.json()['access_token']}"}

    def call(self, method, url, user=ADMIN, password=DEMO_PASSWORD, **kwargs):
        """One request as this user (signed in fresh each time). user=None sends no token at all."""
        headers = self.headers(user, password) if user else {}
        return self.client.request(method, url, headers=headers, **kwargs)

    def activity(self, **params):
        response = self.call("GET", "/admin/activity", params=params)
        assert response.status_code == 200, response.text
        return response.json()


def person(user_id="t-ada", **overrides):
    data = {"id": user_id, "name": "Test Person", "department": "engineering", "role": "Engineer", "clearance_level": 1}
    data.update(overrides)
    return data


def resource(resource_id="t-res-1", **overrides):
    data = {"id": resource_id, "name": "Test Handbook X", "department": "hr", "sensitivity": "public", "resource_type": "document"}
    data.update(overrides)
    return data