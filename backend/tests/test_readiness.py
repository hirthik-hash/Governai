# backend/tests/test_readiness.py

"""Phase 7: GET /readyz - can this process do its job (database and Redis), without revealing why not."""

import fakeredis
import redis
from fastapi.testclient import TestClient

from api.app import create_app
from api.bootstrap import build_app
from auth.passwords import PasswordService
from core.config import Settings
from tests.api_harness import ApiHarness

FAST = PasswordService(time_cost=1, memory_cost=8, parallelism=1)


def ok():
    return None


def boom():
    raise RuntimeError("password=hunter2 host=10.0.0.5")


def client_with(checks):
    harness = ApiHarness()
    return TestClient(create_app(pipeline=harness.pipeline, auth_service=harness.auth, readiness_checks=checks))


class FlakyRedis(fakeredis.FakeStrictRedis):
    """A fake Redis that can be told to stop answering PING."""

    down = False

    def ping(self, *args, **kwargs):
        if self.down:
            raise redis.ConnectionError("connection refused")
        return super().ping(*args, **kwargs)


def real_app(redis_client):
    settings = Settings(_env_file=None, database_url="sqlite://", jwt_secret_key="p" * 48)
    return TestClient(build_app(settings, passwords=FAST, redis_client=redis_client))


def test_it_is_ready_when_every_check_passes():
    response = client_with({"database": ok, "redis": ok}).get("/readyz")

    assert response.status_code == 200
    assert response.json() == {"ready": True, "failing": []}


def test_a_failing_check_is_named_but_its_reason_is_not_revealed():
    response = client_with({"database": ok, "redis": boom}).get("/readyz")

    assert response.status_code == 503
    assert response.json() == {"ready": False, "failing": ["redis"]}
    assert "hunter2" not in response.text and "10.0.0.5" not in response.text


def test_every_failing_check_is_named():
    response = client_with({"database": boom, "redis": boom}).get("/readyz")

    assert response.status_code == 503
    assert response.json()["failing"] == ["database", "redis"]


def test_with_no_checks_configured_it_is_ready():
    response = ApiHarness().client.get("/readyz")

    assert response.status_code == 200
    assert response.json() == {"ready": True, "failing": []}


def test_it_needs_no_sign_in_and_carries_the_security_headers():
    response = client_with({"database": ok}).get("/readyz")

    assert response.status_code == 200
    assert response.headers["x-content-type-options"] == "nosniff"


def test_the_real_wiring_checks_the_database_and_redis():
    client = real_app(FlakyRedis(decode_responses=True))

    response = client.get("/readyz")

    assert response.status_code == 200
    assert response.json() == {"ready": True, "failing": []}


def test_redis_going_down_makes_the_real_app_not_ready():
    redis_client = FlakyRedis(decode_responses=True)
    client = real_app(redis_client)
    redis_client.down = True

    response = client.get("/readyz")

    assert response.status_code == 503
    assert response.json() == {"ready": False, "failing": ["redis"]}