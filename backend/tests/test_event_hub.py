# backend/tests/test_event_hub.py

"""Phase 6: the in-process live-update hub, and the pipeline's use of it."""

import asyncio
import threading

from core.event_hub import Event, EventHub
from tests.api_harness import ADMIN_ID, ApiHarness


def drain(connection):
    items = []
    while not connection.queue.empty():
        items.append(connection.queue.get_nowait())
    return items


class TestEventHub:

    def test_an_event_reaches_its_audience_and_admins_only(self):
        async def scenario():
            hub = EventHub()
            owner = hub.register("user-003", False)
            other = hub.register("user-001", False)
            admin = hub.register("user-007", True)
            delivered = hub.publish(
                Event(topic="requests", action="submitted", request_id="r1", user_ids=frozenset({"user-003"}))
            )
            await asyncio.sleep(0.05)
            return delivered, len(drain(owner)), len(drain(other)), len(drain(admin))

        assert asyncio.run(scenario()) == (2, 1, 0, 1)

    def test_an_event_can_exclude_admins(self):
        async def scenario():
            hub = EventHub()
            owner = hub.register("user-003", False)
            admin = hub.register("user-007", True)
            hub.publish(Event(topic="requests", action="submitted", user_ids=frozenset({"user-003"}), admins=False))
            await asyncio.sleep(0.05)
            return len(drain(owner)), len(drain(admin))

        assert asyncio.run(scenario()) == (1, 0)

    def test_an_unregistered_connection_receives_nothing(self):
        async def scenario():
            hub = EventHub()
            admin = hub.register("user-007", True)
            hub.unregister(admin)
            delivered = hub.publish(Event(topic="system", action="changed"))
            await asyncio.sleep(0.05)
            return delivered, len(drain(admin)), hub.connection_count()

        assert asyncio.run(scenario()) == (0, 0, 0)

    def test_a_client_that_falls_behind_is_told_to_resync(self):
        async def scenario():
            hub = EventHub(queue_size=2)
            admin = hub.register("user-007", True)
            for _ in range(3):
                hub.publish(Event(topic="system", action="changed"))
            await asyncio.sleep(0.05)
            return drain(admin)

        assert asyncio.run(scenario()) == [{"type": "resync"}]

    def test_publishing_from_another_thread_is_safe(self):
        async def scenario():
            hub = EventHub()
            admin = hub.register("user-007", True)
            thread = threading.Thread(target=hub.publish, args=(Event(topic="system", action="changed"),))
            thread.start()
            thread.join()
            await asyncio.sleep(0.05)
            return drain(admin)

        assert asyncio.run(scenario()) == [
            {"type": "event", "topic": "system", "action": "changed", "request_id": None}
        ]

    def test_publishing_to_a_closed_loop_does_not_raise_and_drops_the_connection(self):
        hub = EventHub()

        async def register():
            hub.register("user-007", True)

        asyncio.run(register())   # the loop is closed as soon as run() returns
        assert hub.connection_count() == 1

        assert hub.publish(Event(topic="system", action="changed")) == 0
        assert hub.connection_count() == 0

    def test_the_payload_carries_only_the_hint(self):
        event = Event(topic="requests", action="resolved", request_id="req-1", user_ids=frozenset({"user-003"}))

        assert event.payload() == {
            "type": "event", "topic": "requests", "action": "resolved", "request_id": "req-1",
        }


class ExplodingHub:
    def publish(self, event):
        raise RuntimeError("the hub is broken")


class TestPipelineAnnouncements:

    def test_a_failing_hub_never_breaks_a_decision(self):
        harness = ApiHarness()
        harness.pipeline.event_hub = ExplodingHub()

        response = harness.as_user(ADMIN_ID).post("/requests", json={"resource_id": "resource-001", "request_id": "req-hub-001"})

        assert response.status_code == 200
        assert response.json()["status"] == "granted"