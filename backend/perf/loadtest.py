# backend/perf/loadtest.py

"""
Baseline measurements (Phase 7).

Starts its OWN backend on port 8012 with an empty throwaway SQLite database and Redis database 2,
signs in the demo users, runs the scenarios below, and writes the numbers to a markdown file. It
never touches your development database, your dev backend or Redis database 0.

Run from backend/ with the project's venv python:

    python perf/loadtest.py --out perf-results.md

Scenario groups (choose with --only; the default is all of them):
  baseline         healthz, sign-in (Argon2), an authenticated read
  writes           access requests that are granted, escalated and resolved
  responsiveness   how long a trivial request waits while access requests are being processed
  ws               live-update delivery to many connected sockets
  growth           read routes as the ledger grows (250, 1000, 2500 records by default)
  restart          how long the backend takes to start with that data in its database

The rate limits are raised for the spawned server so the numbers describe the app, not the limiter.
"""

import argparse
import asyncio
import json
import math
import os
import platform
import sqlite3
import subprocess
import sys
import tempfile
import time
from collections import defaultdict
from dataclasses import asdict, dataclass
from datetime import datetime
from importlib import metadata
from pathlib import Path
from typing import Optional

import httpx
import redis
from websockets.asyncio.client import connect

BACKEND_DIR = Path(__file__).resolve().parent.parent
PASSWORD = "Demo-Passw0rd-Change-Me"
ADMIN = "user-007"
USERS = [
    "user-001", "user-002", "user-003", "user-004", "user-005",
    "user-006", "user-008", "user-010", "user-011", "user-012",
]
SEED_USERS = [user for user in USERS if user != "user-003"]   # user-003 is kept for escalations
GRANTED_RESOURCE = "resource-001"       # public: always granted
ESCALATING_RESOURCE = "resource-003"    # user-003 needs approval, from user-004
GROUPS = ["baseline", "writes", "responsiveness", "ws", "growth", "restart"]
TITLES = {
    "baseline": "Baseline: sign-in and simple reads",
    "writes": "Writes: granting, escalating and resolving requests",
    "responsiveness": "Event-loop responsiveness while requests are processed",
    "ws": "Live updates: delivery to connected sockets",
    "growth": "Growth: read routes as the ledger gets bigger",
    "restart": "Restart with data in the database",
}


# ---------------------------------------------------------------- statistics


def percentile(sorted_values: list[float], fraction: float) -> float:
    """Nearest-rank percentile of an ascending list. 0.0 for an empty list."""
    if not sorted_values:
        return 0.0
    rank = math.ceil(fraction * len(sorted_values))
    return sorted_values[min(len(sorted_values), max(1, rank)) - 1]


@dataclass(frozen=True)
class Stats:
    count: int       # calls that succeeded
    errors: int
    seconds: float   # wall-clock time of the whole run
    p50: float
    p95: float
    p99: float
    maximum: float

    @property
    def per_second(self) -> float:
        return self.count / self.seconds if self.seconds > 0 else 0.0


def summarize(latencies_ms: list[float], errors: int, seconds: float) -> Stats:
    ordered = sorted(latencies_ms)
    return Stats(
        count=len(ordered),
        errors=errors,
        seconds=seconds,
        p50=percentile(ordered, 0.50),
        p95=percentile(ordered, 0.95),
        p99=percentile(ordered, 0.99),
        maximum=ordered[-1] if ordered else 0.0,
    )


def markdown_table(header: list[str], rows: list[list[str]]) -> str:
    lines = ["| " + " | ".join(header) + " |", "|" + "|".join("---" for _ in header) + "|"]
    lines.extend("| " + " | ".join(row) + " |" for row in rows)
    return "\n".join(lines)


def parse_sizes(text: str) -> list[int]:
    """"250,1000,2500" -> [250, 1000, 2500]. Positive and strictly increasing, or ValueError."""
    sizes = [int(part) for part in text.split(",") if part.strip()]
    if not sizes or any(size <= 0 for size in sizes) or sizes != sorted(set(sizes)):
        raise ValueError("sizes must be positive and strictly increasing, for example 250,1000,2500")
    return sizes


def ms(value: float) -> str:
    return f"{value:.1f}"


STATS_HEADER = ["Scenario", "OK", "Concurrency", "Errors", "Per second", "p50 ms", "p95 ms", "p99 ms", "max ms"]


def stats_row(label: str, concurrency: int, stats: Stats) -> list[str]:
    return [
        label, str(stats.count), str(concurrency), str(stats.errors),
        f"{stats.per_second:.1f}", ms(stats.p50), ms(stats.p95), ms(stats.p99), ms(stats.maximum),
    ]


def log(message: str) -> None:
    print(f"[{datetime.now().strftime('%H:%M:%S')}] {message}", flush=True)


# -------------------------------------------------------------------- server


class Server:
    """A throwaway backend process."""

    def __init__(self, port: int, db_path: Path, redis_url: str, log_level: str, log_path: Path, extra_env: Optional[dict] = None):
        self.port = port
        self.base_url = f"http://127.0.0.1:{port}"
        self._db_path = db_path
        self._redis_url = redis_url
        self._log_level = log_level
        self._log_path = log_path
        self._process: Optional[subprocess.Popen] = None
        self._extra_env = extra_env or {}
        self._log_file = None

    def start(self) -> float:
        """Starts the backend and returns the seconds until it answers /healthz."""
        redis.Redis.from_url(self._redis_url).flushdb()
        env = dict(os.environ)
        env.update({
            "APP_ENV": "development",
            "DATABASE_URL": "sqlite:///" + self._db_path.as_posix(),
            "REDIS_URL": self._redis_url,
            "LOG_LEVEL": self._log_level,
            "RATE_LIMIT_SUBMIT_PER_MINUTE": "1000000",
            "RATE_LIMIT_AI_PER_MINUTE": "1000000",
            "PYTHONUNBUFFERED": "1",
        })
        env.update(self._extra_env)
        self._log_file = open(self._log_path, "ab")
        started = time.perf_counter()
        self._process = subprocess.Popen(
            [
                sys.executable, "-m", "uvicorn", "api.bootstrap:build_app", "--factory",
                "--host", "127.0.0.1", "--port", str(self.port), "--log-level", "warning",
            ],
            cwd=str(BACKEND_DIR), env=env, stdout=self._log_file, stderr=subprocess.STDOUT,
        )
        deadline = started + 180
        while time.perf_counter() < deadline:
            if self._process.poll() is not None:
                tail = self._log_path.read_text(errors="replace")[-1500:]
                raise RuntimeError(f"The backend exited while starting. Its output ended:\n{tail}")
            try:
                if httpx.get(self.base_url + "/healthz", timeout=1.0).status_code == 200:
                    return time.perf_counter() - started
            except httpx.HTTPError:
                pass
            time.sleep(0.25)
        raise RuntimeError("The backend did not answer /healthz within 180 seconds.")

    def stop(self) -> None:
        if self._process is not None and self._process.poll() is None:
            self._process.terminate()
            try:
                self._process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                self._process.kill()
                self._process.wait(timeout=20)
        self._process = None
        if self._log_file is not None:
            self._log_file.close()
            self._log_file = None


# ------------------------------------------------------------- load plumbing


class Bench:

    def __init__(self, base_url: str):
        self.client = httpx.AsyncClient(
            base_url=base_url,
            timeout=120.0,
            limits=httpx.Limits(max_connections=400, max_keepalive_connections=200),
        )
        self.tokens: dict[str, str] = {}
        self._sequence = 0

    async def close(self) -> None:
        await self.client.aclose()

    def new_id(self, prefix: str) -> str:
        self._sequence += 1
        return f"{prefix}-{self._sequence}"

    def headers(self, user_id: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.tokens[user_id]}"}

    async def sign_in_everyone(self) -> None:
        for user_id in [ADMIN, *USERS]:
            response = await self.client.post("/auth/login", json={"user_id": user_id, "password": PASSWORD})
            response.raise_for_status()
            self.tokens[user_id] = response.json()["access_token"]

    async def call(self, method: str, url: str, ok: tuple = (200,), **kwargs) -> tuple[float, bool]:
        """One request. Returns (milliseconds, whether the status was one of ok)."""
        started = time.perf_counter()
        try:
            response = await self.client.request(method, url, **kwargs)
        except httpx.HTTPError:
            return (time.perf_counter() - started) * 1000, False
        return (time.perf_counter() - started) * 1000, response.status_code in ok


async def run_load(total: int, concurrency: int, make_call) -> Stats:
    """Runs total calls, at most `concurrency` at once. make_call(index) returns an awaitable (ms, ok)."""
    gate = asyncio.Semaphore(concurrency)
    latencies: list[float] = []
    errors = 0

    async def one(index: int) -> None:
        nonlocal errors
        async with gate:
            elapsed, ok = await make_call(index)
        if ok:
            latencies.append(elapsed)
        else:
            errors += 1

    started = time.perf_counter()
    await asyncio.gather(*(one(index) for index in range(total)))
    return summarize(latencies, errors, time.perf_counter() - started)


def granted_call(bench: Bench, index: int):
    user = SEED_USERS[index % len(SEED_USERS)]
    return bench.call(
        "POST", "/requests",
        json={"resource_id": GRANTED_RESOURCE, "request_id": bench.new_id("w")},
        headers=bench.headers(user),
    )


async def ledger_totals(bench: Bench) -> dict:
    summary = (await bench.client.get("/audit/summary", headers=bench.headers(ADMIN))).json()
    pending = (await bench.client.get("/requests/pending", headers=bench.headers(ADMIN))).json()
    return {"ledger_records": summary["total_requests"], "pending": pending["count"]}


# ----------------------------------------------------------------- scenarios


async def scenario_baseline(bench: Bench) -> tuple[str, dict]:
    rows, data = [], {}

    async def measure(label: str, concurrency: int, total: int, make_call) -> None:
        log(f"  {label}")
        stats = await run_load(total, concurrency, make_call)
        rows.append(stats_row(label, concurrency, stats))
        data[label] = asdict(stats)

    await measure("GET /healthz (no auth, no database)", 16, 2000, lambda i: bench.call("GET", "/healthz"))
    await measure(
        "POST /auth/login (Argon2 verify)", 8, 120,
        lambda i: bench.call("POST", "/auth/login", json={"user_id": USERS[i % len(USERS)], "password": PASSWORD}),
    )
    await measure(
        "GET /auth/me (token, user and role lookup)", 16, 1000,
        lambda i: bench.call("GET", "/auth/me", headers=bench.headers(ADMIN)),
    )
    return f"## {TITLES['baseline']}\n\n" + markdown_table(STATS_HEADER, rows) + "\n", data


async def scenario_writes(bench: Bench) -> tuple[str, dict]:
    rows, data = [], {}

    log("  granting public requests")
    stats = await run_load(600, 8, lambda i: granted_call(bench, i))
    rows.append(stats_row("POST /requests, granted (public resource)", 8, stats))
    data["granted"] = asdict(stats)

    ids = [bench.new_id("esc") for _ in range(100)]
    log("  escalating requests")
    stats = await run_load(
        100, 8,
        lambda i: bench.call(
            "POST", "/requests", ok=(202,),
            json={"resource_id": ESCALATING_RESOURCE, "request_id": ids[i]}, headers=bench.headers("user-003"),
        ),
    )
    rows.append(stats_row("POST /requests, escalated (waits for approval)", 8, stats))
    data["escalated"] = asdict(stats)

    log("  resolving the escalations")
    stats = await run_load(
        100, 8,
        lambda i: bench.call(
            "POST", f"/requests/{ids[i]}/resolve", json={"decision": "approved"}, headers=bench.headers("user-004"),
        ),
    )
    rows.append(stats_row("POST /requests/{id}/resolve (approve)", 8, stats))
    data["resolved"] = asdict(stats)

    return f"## {TITLES['writes']}\n\n" + markdown_table(STATS_HEADER, rows) + "\n", data


async def scenario_responsiveness(bench: Bench) -> tuple[str, dict]:
    async def probe(stop: asyncio.Event) -> list[float]:
        samples: list[float] = []
        while not stop.is_set():
            elapsed, ok = await bench.call("GET", "/healthz")
            if ok:
                samples.append(elapsed)
            await asyncio.sleep(0.05)
        return samples

    log("  probing an idle server")
    stop = asyncio.Event()
    task = asyncio.create_task(probe(stop))
    await asyncio.sleep(3)
    stop.set()
    idle = summarize(await task, 0, 3.0)

    log("  probing while 300 requests are processed")
    stop = asyncio.Event()
    task = asyncio.create_task(probe(stop))
    load = await run_load(300, 8, lambda i: granted_call(bench, i))
    stop.set()
    busy_samples = await task
    busy = summarize(busy_samples, 0, load.seconds)

    rows = [
        ["GET /healthz while idle", str(idle.count), ms(idle.p50), ms(idle.p95), ms(idle.p99), ms(idle.maximum)],
        ["GET /healthz while 300 requests are processed", str(busy.count), ms(busy.p50), ms(busy.p95), ms(busy.p99), ms(busy.maximum)],
    ]
    text = (
        f"## {TITLES['responsiveness']}\n\n"
        "A trivial request is sent every 50 ms. If processing an access request blocks the server's event loop, "
        "the probe has to wait for it, and its latency rises.\n\n"
        + markdown_table(["Probe", "Samples", "p50 ms", "p95 ms", "p99 ms", "max ms"], rows)
        + f"\n\nThe 300 requests themselves took {load.seconds:.1f} s ({load.per_second:.1f} per second).\n"
    )
    return text, {"idle": asdict(idle), "busy": asdict(busy), "load": asdict(load)}


async def open_socket(ws_url: str, token: str, gate: asyncio.Semaphore):
    async with gate:
        started = time.perf_counter()
        socket = await connect(ws_url, max_size=1_048_576, open_timeout=30)
        await socket.send(json.dumps({"type": "auth", "token": token}))
        reply = json.loads(await asyncio.wait_for(socket.recv(), 30))
        if reply.get("type") != "ready":
            raise RuntimeError(f"unexpected reply while signing in: {reply}")
        return socket, (time.perf_counter() - started) * 1000


async def scenario_ws(bench: Bench, base_url: str, socket_counts: list[int], events: int = 15) -> tuple[str, dict]:
    ws_url = base_url.replace("http://", "ws://", 1) + "/ws"
    token = bench.tokens[ADMIN]
    rows, data = [], {}

    for count in socket_counts:
        log(f"  {count} sockets, {events} events")
        gate = asyncio.Semaphore(50)
        started = time.perf_counter()
        opened = await asyncio.gather(*(open_socket(ws_url, token, gate) for _ in range(count)), return_exceptions=True)
        connect_seconds = time.perf_counter() - started
        good = [item for item in opened if not isinstance(item, BaseException)]
        sockets = [socket for socket, _ in good]
        connect_ms = sorted(elapsed for _, elapsed in good)

        arrivals: dict[str, list[float]] = defaultdict(list)
        sent: dict[str, float] = {}

        async def reader(socket) -> None:
            try:
                async for raw in socket:
                    message = json.loads(raw)
                    if message.get("type") == "event" and message.get("request_id"):
                        arrivals[message["request_id"]].append(time.perf_counter())
            except Exception:
                return

        readers = [asyncio.create_task(reader(socket)) for socket in sockets]
        publisher = SEED_USERS[0]
        for _ in range(events):
            request_id = bench.new_id("ws")
            sent[request_id] = time.perf_counter()
            await bench.call(
                "POST", "/requests",
                json={"resource_id": GRANTED_RESOURCE, "request_id": request_id}, headers=bench.headers(publisher),
            )
            await asyncio.sleep(0.05)
        await asyncio.sleep(2)

        for task in readers:
            task.cancel()
        await asyncio.gather(*readers, return_exceptions=True)
        await asyncio.gather(*(socket.close() for socket in sockets), return_exceptions=True)

        latencies = [
            (arrived - sent[request_id]) * 1000
            for request_id, times in arrivals.items() if request_id in sent for arrived in times
        ]
        expected = len(sockets) * events
        stats = summarize(latencies, expected - len(latencies), connect_seconds)
        rows.append([
            str(count), str(len(sockets)), f"{connect_seconds:.1f}", ms(percentile(connect_ms, 0.95)),
            f"{len(latencies)} of {expected}", ms(stats.p50), ms(stats.p95), ms(stats.p99), ms(stats.maximum),
        ])
        data[str(count)] = {"connected": len(sockets), "connect_seconds": connect_seconds, "delivery": asdict(stats)}

    text = (
        f"## {TITLES['ws']}\n\n"
        "Every socket belongs to an admin, so every submitted request is announced to all of them. Delivery time "
        "runs from just before the request is sent until the event arrives at a socket.\n\n"
        + markdown_table(
            ["Sockets", "Connected", "Connect all (s)", "Connect p95 ms", "Events received",
             "Delivery p50 ms", "p95 ms", "p99 ms", "max ms"],
            rows,
        )
        + "\n"
    )
    return text, data


async def scenario_growth(bench: Bench, sizes: list[int]) -> tuple[str, dict]:
    text = f"## {TITLES['growth']}\n\nEvery tenth seeded request is an escalation left waiting for approval; the rest are granted.\n"
    data: dict = {}
    seeded = 0
    first_id: Optional[str] = None

    for target in sizes:
        count = target - seeded
        ids = [bench.new_id("g") for _ in range(count)]
        if first_id is None:
            first_id = ids[0]
        base = seeded

        def seed_call(index: int, ids=ids, base=base):
            position = base + index
            if position % 10 == 9:
                return bench.call(
                    "POST", "/requests", ok=(202,),
                    json={"resource_id": ESCALATING_RESOURCE, "request_id": ids[index]}, headers=bench.headers("user-003"),
                )
            user = SEED_USERS[position % len(SEED_USERS)]
            return bench.call(
                "POST", "/requests",
                json={"resource_id": GRANTED_RESOURCE, "request_id": ids[index]}, headers=bench.headers(user),
            )

        log(f"  seeding up to {target} requests")
        seed_stats = await run_load(count, 8, seed_call)
        seeded = target

        totals = await ledger_totals(bench)
        endpoints = [
            ("GET /requests/lifecycle", "/requests/lifecycle"),
            ("GET /audit (every record)", "/audit"),
            ("GET /audit/summary", "/audit/summary"),
            ("GET /requests/pending (admin: all)", "/requests/pending"),
            ("GET /requests/{id}/timeline (one request)", f"/requests/{first_id}/timeline"),
        ]
        rows = []
        results = {}
        for label, url in endpoints:
            latencies: list[float] = []
            errors = 0
            size = 0
            started = time.perf_counter()
            for _ in range(15):
                call_started = time.perf_counter()
                response = await bench.client.get(url, headers=bench.headers(ADMIN))
                elapsed = (time.perf_counter() - call_started) * 1000
                if response.status_code == 200:
                    latencies.append(elapsed)
                    size = len(response.content)
                else:
                    errors += 1
            stats = summarize(latencies, errors, time.perf_counter() - started)
            rows.append([label, ms(stats.p50), ms(stats.p95), ms(stats.maximum), f"{size / 1024:.1f}", str(errors)])
            results[label] = {**asdict(stats), "payload_bytes": size}

        text += (
            f"\n### {totals['ledger_records']} ledger records, {totals['pending']} waiting for approval\n\n"
            f"Seeding {count} requests ran at {seed_stats.per_second:.1f} per second "
            f"(p95 {ms(seed_stats.p95)} ms, {seed_stats.errors} errors).\n\n"
            + markdown_table(["Endpoint (15 calls, one at a time)", "p50 ms", "p95 ms", "max ms", "Payload KB", "Errors"], rows)
            + "\n"
        )
        data[str(target)] = {"totals": totals, "seeding": asdict(seed_stats), "endpoints": results}
    return text, data


# ---------------------------------------------------------------------- main


def header_section(args: argparse.Namespace, startup_seconds: float) -> str:
    rows = [
        ["Date", datetime.now().strftime("%Y-%m-%d %H:%M")],
        ["Machine", args.machine or "not given"],
        ["Operating system", platform.platform()],
        ["Python", platform.python_version()],
        ["uvicorn", metadata.version("uvicorn")],
        ["SQLite library", sqlite3.sqlite_version],
        ["Server", "one uvicorn worker (one process), a SQLite file, Redis"],
        ["Application log level", args.log_level],
        ["Rate limits", "raised, so the limiter does not shape the numbers"],
        ["Extra settings", ", ".join(f"{key}={value}" for key, value in args.env_pairs.items()) or "none"],
        ["Start-up with an empty database", f"{startup_seconds:.1f} s"],
    ]
    title = "GovernAI performance baseline" + (f" - {args.label}" if args.label else "")
    return f"# {title}\n\n" + markdown_table(["Setting", "Value"], rows) + "\n"


async def run(args: argparse.Namespace) -> None:
    groups = [group.strip() for group in args.only.split(",") if group.strip()] or list(GROUPS)
    unknown = [group for group in groups if group not in GROUPS]
    if unknown:
        raise SystemExit(f"Unknown group(s): {', '.join(unknown)}. Choose from: {', '.join(GROUPS)}")
    seed_sizes = parse_sizes(args.seed_sizes)
    socket_counts = parse_sizes(args.ws_sockets)

    sections: list[str] = []
    data: dict = {}
    with tempfile.TemporaryDirectory(prefix="governai-loadtest-", ignore_cleanup_errors=True) as tmp:
        tmp_path = Path(tmp)
        server = Server(args.port, tmp_path / "loadtest.db", args.redis_url, args.log_level, tmp_path / "server.log", args.env_pairs)
        log(f"Starting a throwaway backend on port {args.port} ...")
        startup_seconds = server.start()
        log(f"Ready in {startup_seconds:.1f} s")
        sections.append(header_section(args, startup_seconds))
        bench = Bench(server.base_url)
        try:
            await bench.sign_in_everyone()
            for group in groups:
                log(f"== {group} ==")
                try:
                    if group == "baseline":
                        text, result = await scenario_baseline(bench)
                    elif group == "writes":
                        text, result = await scenario_writes(bench)
                    elif group == "responsiveness":
                        text, result = await scenario_responsiveness(bench)
                    elif group == "ws":
                        text, result = await scenario_ws(bench, server.base_url, socket_counts)
                    elif group == "growth":
                        text, result = await scenario_growth(bench, seed_sizes)
                    else:   # restart
                        before = await ledger_totals(bench)
                        await bench.close()
                        server.stop()
                        log("  restarting the backend on the same database")
                        seconds = server.start()
                        bench = Bench(server.base_url)
                        await bench.sign_in_everyone()
                        after = await ledger_totals(bench)
                        text = (
                            f"## {TITLES['restart']}\n\n"
                            f"Start-up with {before['ledger_records']} ledger records and {before['pending']} waiting "
                            f"escalations in the database: {seconds:.1f} s (an empty database took {startup_seconds:.1f} s). "
                            f"After the restart the ledger held {after['ledger_records']} records and {after['pending']} waiting.\n"
                        )
                        result = {"seconds": seconds, "before": before, "after": after}
                    sections.append(text)
                    data[group] = result
                except Exception as error:
                    log(f"  {group} failed: {type(error).__name__}: {error}")
                    sections.append(f"## {TITLES[group]}\n\nThis scenario failed: {type(error).__name__}: {error}\n")
        finally:
            await bench.close()
            server.stop()

    out = Path(args.out)
    out.write_text("\n".join(sections), encoding="utf-8")
    out.with_suffix(".json").write_text(json.dumps(data, indent=2), encoding="utf-8")
    log(f"Wrote {out} and {out.with_suffix('.json')}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="GovernAI baseline measurements")
    parser.add_argument("--out", default="perf-results.md", help="markdown file to write (a .json file is written beside it)")
    parser.add_argument("--machine", default="", help="a description of this computer, for the report")
    parser.add_argument("--label", default="", help="a title suffix for the report")
    parser.add_argument("--log-level", default="WARNING", help="the backend's application log level")
    parser.add_argument("--only", default="", help="comma-separated groups: " + ", ".join(GROUPS))
    parser.add_argument("--seed-sizes", default="250,1000,2500", help="ledger sizes to measure at")
    parser.add_argument("--ws-sockets", default="25,100,300", help="numbers of live-update sockets to test")
    parser.add_argument("--port", type=int, default=8012)
    parser.add_argument("--redis-url", default="redis://localhost:6379/2")
    parser.add_argument("--env", action="append", default=[], metavar="KEY=VALUE",
                        help="an extra environment setting for the spawned backend (repeatable)")
    args = parser.parse_args()
    args.env_pairs = dict(item.split("=", 1) for item in args.env)
    return args


if __name__ == "__main__":
    asyncio.run(run(parse_args()))