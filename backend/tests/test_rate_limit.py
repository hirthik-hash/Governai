# backend/tests/test_rate_limit.py

"""Phase 7: the rate-limit counters, in memory and in Redis (fakeredis), behaving the same way."""

import fakeredis
import pytest

from core.rate_limit import InMemoryRateLimiter, RedisRateLimiter


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


@pytest.fixture(params=["memory", "redis"])
def limiter(request):
    if request.param == "memory":
        return InMemoryRateLimiter(now_fn=Clock())
    return RedisRateLimiter(fakeredis.FakeRedis(decode_responses=True))


def test_hits_are_counted(limiter):
    assert limiter.count("k") == 0

    assert [limiter.hit("k", 60) for _ in range(3)] == [1, 2, 3]
    assert limiter.count("k") == 3


def test_keys_are_independent(limiter):
    limiter.hit("a", 60)
    limiter.hit("a", 60)
    limiter.hit("b", 60)

    assert (limiter.count("a"), limiter.count("b")) == (2, 1)


def test_reset_clears_only_that_key(limiter):
    limiter.hit("a", 60)
    limiter.hit("b", 60)

    limiter.reset("a")

    assert (limiter.count("a"), limiter.count("b")) == (0, 1)


def test_retry_after_is_positive_and_within_the_window(limiter):
    limiter.hit("k", 60)

    assert 1 <= limiter.retry_after("k") <= 60


def test_memory_window_expires_and_a_new_one_starts():
    clock = Clock()
    limiter = InMemoryRateLimiter(now_fn=clock)
    limiter.hit("k", 60)
    limiter.hit("k", 60)

    clock.now += 61

    assert limiter.count("k") == 0
    assert limiter.hit("k", 60) == 1


def test_memory_window_does_not_slide_with_later_hits():
    clock = Clock()
    limiter = InMemoryRateLimiter(now_fn=clock)
    limiter.hit("k", 60)
    clock.now += 40
    limiter.hit("k", 60)

    clock.now += 21   # 61 seconds after the FIRST hit

    assert limiter.count("k") == 0


def test_redis_key_expires_by_ttl():
    redis_client = fakeredis.FakeRedis(decode_responses=True)
    limiter = RedisRateLimiter(redis_client)

    limiter.hit("k", 60)

    assert 0 < redis_client.ttl("governai:rl:k") <= 60