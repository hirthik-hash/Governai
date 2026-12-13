# backend/tests/test_bootstrap_environments.py

"""
Phase 7: which environments count as local.

Only APP_ENV=development or test (any capitalisation) is local. Everything else, including typos
such as "prod" or "Production", is treated like production: no demo users, no demo password, no API
docs, and a refusal to start with the public development signing secret.
"""

import fakeredis
import pytest
from fastapi.testclient import TestClient

from api.bootstrap import build_app
from auth.passwords import PasswordService
from core.config import DEFAULT_JWT_SECRET, Settings

FAST = PasswordService(time_cost=1, memory_cost=8, parallelism=1)
PRIVATE_SECRET = "p" * 48
DEMO_PASSWORD = "Demo-Passw0rd-Change-Me"


def build(**overrides):
    fields = dict(database_url="sqlite://", jwt_secret_key=PRIVATE_SECRET)
    fields.update(overrides)
    settings = Settings(_env_file=None, **fields)
    return TestClient(build_app(settings, passwords=FAST, redis_client=fakeredis.FakeStrictRedis(decode_responses=True)))


def demo_login_works(client):
    return client.post("/auth/login", json={"user_id": "user-007", "password": DEMO_PASSWORD}).status_code == 200


class TestDemoData:

    @pytest.mark.parametrize("env", ["development", "test", "Development", " TEST "])
    def test_local_environments_get_the_demo_users(self, env):
        assert demo_login_works(build(app_env=env))

    @pytest.mark.parametrize("env", ["production", "staging", "prod", "Production", "qa", ""])
    def test_every_other_environment_gets_none(self, env):
        assert not demo_login_works(build(app_env=env))


class TestApiDocs:

    def test_local_environments_serve_the_docs(self):
        assert build(app_env="development").get("/docs").status_code == 200

    @pytest.mark.parametrize("env", ["production", "staging", "prod"])
    def test_other_environments_do_not(self, env):
        client = build(app_env=env)

        assert client.get("/docs").status_code == 404
        assert client.get("/openapi.json").status_code == 404


class TestSigningSecret:

    @pytest.mark.parametrize("env", ["production", "staging", "prod"])
    def test_the_public_development_secret_is_refused_outside_local_environments(self, env):
        with pytest.raises(RuntimeError, match="JWT_SECRET_KEY"):
            build(app_env=env, jwt_secret_key=DEFAULT_JWT_SECRET)

    def test_it_is_still_allowed_locally(self):
        build(app_env="development", jwt_secret_key=DEFAULT_JWT_SECRET)   # must not raise