# GovernAI - Performance baseline

Phase 7. Measured with `backend/perf/loadtest.py`, which starts its own backend (one uvicorn worker, a
throwaway SQLite file, Redis database 2) and drives it over HTTP and WebSocket. The numbers are for one
laptop and one process. They show where time goes, not what a server would do.

## Setup

| Setting | Value |
|---|---|
| Machine | Intel Core 5 210H (8 cores, 12 threads), 15.6 GB RAM, Windows 11 Home |
| Software | Python 3.14.5, uvicorn 0.53.0, SQLite 3.50.4, one worker |
| Rate limits | Raised for the tests, so the limiter does not shape the numbers |
| Logging | WARNING unless stated |
| Measured | 13 and 14 December 2026 |

Absolute numbers on this laptop move a lot between sessions: the same SQLite default measured 21.7 granted
requests per second on the 13th and 12.8 on the 14th. Compare numbers only within one session. The SQLite
comparison below was run three times, in rotating order, for that reason.

## Results before the changes in this phase

### Sign-in and simple reads (16 or 8 callers at a time)

| Scenario | Per second | p50 ms | p95 ms |
|---|---|---|---|
| GET /healthz (no auth, no database) | 181.9 | 70.8 | 182.8 |
| POST /auth/login (Argon2 verify) | 28.6 | 275.5 | 325.0 |
| GET /auth/me (token, user and role lookup) | 178.5 | 70.1 | 189.4 |

One /healthz takes 4.4 ms when the server is idle (p50). The rest of the 70 ms is queueing behind the other
callers and the Python test client, so treat the simple-read rate as a lower bound. Sign-in is slow on
purpose: Argon2 is meant to cost tens to hundreds of milliseconds per guess.

### Writes (8 callers at a time, SQLite journal DELETE, synchronous FULL)

| Scenario | Per second | p50 ms | p95 ms |
|---|---|---|---|
| Access request, granted | 21.7 | 361.4 | 506.1 |
| Access request, escalated | 27.7 | 287.8 | 353.8 |
| Resolve an escalation | 31.6 | 240.6 | 426.2 |

The request routes handle one request at a time, so 8 callers queue: about 46 ms of work per granted request.
Each granted request commits about eight times (seven decision steps, then the audit record), and every commit
waits for the disk. INFO logging, the application default, cost about 7 percent (20.2 per second) and made the
slowest requests slower (p99 964 ms against 579 ms).

### Responsiveness while requests are processed

A trivial /healthz every 50 ms: idle p50 4.4 ms, p95 6.1 ms. While 300 requests were being processed, 8 at a
time: p50 62.4 ms, p95 193.0 ms, max 268.9 ms.

The request routes run the whole pipeline on the server's event loop, so other requests wait while one is
processed. That is deliberate (see "Known limits").

### Live updates

Every submitted request was announced to every connected admin socket. Nothing was lost.

| Sockets | Connect all | Events received | Delivery p50 ms | p95 ms | max ms |
|---|---|---|---|---|---|
| 25 | 0.1 s | 375 of 375 | 53.8 | 68.2 | 68.7 |
| 100 | 0.5 s | 1500 of 1500 | 61.0 | 73.6 | 76.5 |
| 300 | 1.3 s | 4500 of 4500 | 78.8 | 104.0 | 123.2 |

Delivery time includes the time the request itself takes to be processed.

### Growth: read routes as the ledger gets bigger (before the lifecycle index)

| Ledger records | /requests/lifecycle p50 | /audit p50 (payload) | /audit/summary p50 | /requests/pending p50 | Timeline p50 |
|---|---|---|---|---|---|
| 1,270 | 412 ms | 36 ms (0.8 MB) | 11 ms | 8 ms | 10 ms |
| 1,945 | 624 ms | 38 ms (1.3 MB) | 8 ms | 8 ms | 9 ms |
| 3,295 | 1,104 ms | 60 ms (2.1 MB) | 8 ms | 11 ms | 11 ms |

Writes did not slow down as the ledger grew: seeding ran at 20 to 21 requests per second at every size.
Restarting with 3,295 records and 250 waiting escalations took 2.7 seconds (an empty database took 5.4
seconds, because it creates the demo users).

### SQLite settings: granted requests per second, three runs each in rotating order

| Journal mode | Synchronous | Runs | Median | Range |
|---|---|---|---|---|
| DELETE (the SQLite default) | FULL | 12.8, 13.2, 12.4 | 12.8 | 12.4 - 13.2 |
| WAL | FULL | 22.6, 23.0, 21.3 | 22.6 | 21.3 - 23.0 |
| WAL | NORMAL | 28.8, 27.7, 27.6 | 27.7 | 27.6 - 28.8 |

The ranges do not overlap, so the differences are real.

## What changed because of these numbers

1. **WAL with FULL is now the default** (SQLITE_JOURNAL_MODE=WAL, SQLITE_SYNCHRONOUS=FULL). It gives about 1.8
   times the write throughput and every commit is still durable. WAL with NORMAL is a further 22 percent, but
   it can lose the last few commits in a power cut, which is the wrong trade for an audit ledger. Set
   SQLITE_SYNCHRONOUS=NORMAL only if you accept that. Operational notes: WAL keeps two extra files beside the
   database (-wal and -shm), a backup must copy all three or use SQLite's backup command, and WAL does not work
   on a network drive. make_engine() itself still defaults to DELETE; the application's settings choose WAL.
2. **The lifecycle list reads an in-memory index** instead of re-reading the whole decision log on every call.
   That cost about a third of a millisecond per ledger record per call (1.1 seconds at 3,300 records), the page
   refetches on every live event, and the response only ever holds 100 requests. The index is built once at
   start-up, which adds roughly the cost of one old lifecycle call to a restart, and is kept current by
   listeners on the decision logger. The logger now saves an entry to the database before it tells anyone about
   it, so a listener never hears about an entry that was not saved.
3. **The decision logger no longer copies its whole in-memory list for every entry** (it did, to read the last
   item).

## Known limits, and what would address them

- **One request at a time.** Each takes about 25 to 45 ms, so the ceiling is roughly 20 to 40 granted requests
  per second, and other requests wait behind a request being processed (p95 193 ms with 8 callers at once).
  That is the price of keeping the shared in-memory state (the history, geography and timeout trackers and the
  pending list) consistent without locks. Moving the routes onto threads would need a lock around every reader
  and writer of that state, and tests that prove it. Do that only if the ceiling is reached.
- **GET /audit returns every record.** The payload grows with the ledger (2.1 MB at 3,300 records, about 60 ms).
  The audit, security and explainability pages all use the full list, so paging it needs server-side totals
  first. Plan for it before roughly 10,000 records.
- **The decision logger keeps every entry in process memory** as well as in the database. Production does not
  read that copy (it reads the database), so it can be dropped or capped.
- **One backend process.** The event hub, the lifecycle index and the in-memory trackers all assume it.
- **Sign-in speed is set by Argon2** (about 29 per second here), on purpose.

## How to repeat this

From backend/, with the project's venv and the dev servers closed:

    python perf/loadtest.py --out perf-results.md
    python perf/loadtest.py --only writes --env SQLITE_JOURNAL_MODE=DELETE --label "journal DELETE" --out perf-delete.md

Groups: baseline, writes, responsiveness, ws, growth, restart. Run each configuration several times, in
rotating order, before drawing conclusions.
## After the changes in this phase

Measured the same way on 15 December 2026, with WAL and FULL as the default and the lifecycle route reading its in-memory index. Compare it with the growth table above, and keep in mind that absolute numbers vary between sessions.

### Growth: read routes as the ledger gets bigger

Every tenth seeded request is an escalation left waiting for approval; the rest are granted.

#### 225 ledger records, 25 waiting for approval

Seeding 250 requests ran at 29.7 per second (p95 368.6 ms, 0 errors).

| Endpoint (15 calls, one at a time) | p50 ms | p95 ms | max ms | Payload KB | Errors |
|---|---|---|---|---|---|
| GET /requests/lifecycle | 8.2 | 20.1 | 20.1 | 27.7 | 0 |
| GET /audit (every record) | 8.7 | 9.0 | 9.0 | 142.8 | 0 |
| GET /audit/summary | 5.9 | 7.2 | 7.2 | 0.1 | 0 |
| GET /requests/pending (admin: all) | 5.8 | 12.1 | 12.1 | 6.0 | 0 |
| GET /requests/{id}/timeline (one request) | 11.9 | 16.9 | 16.9 | 1.5 | 0 |

#### 900 ledger records, 100 waiting for approval

Seeding 750 requests ran at 31.2 per second (p95 370.5 ms, 0 errors).

| Endpoint (15 calls, one at a time) | p50 ms | p95 ms | max ms | Payload KB | Errors |
|---|---|---|---|---|---|
| GET /requests/lifecycle | 13.4 | 16.5 | 16.5 | 27.7 | 0 |
| GET /audit (every record) | 17.2 | 38.1 | 38.1 | 571.5 | 0 |
| GET /audit/summary | 6.0 | 17.8 | 17.8 | 0.1 | 0 |
| GET /requests/pending (admin: all) | 6.7 | 9.3 | 9.3 | 24.1 | 0 |
| GET /requests/{id}/timeline (one request) | 9.1 | 12.7 | 12.7 | 1.5 | 0 |

#### 2250 ledger records, 250 waiting for approval

Seeding 1500 requests ran at 26.1 per second (p95 459.5 ms, 0 errors).

| Endpoint (15 calls, one at a time) | p50 ms | p95 ms | max ms | Payload KB | Errors |
|---|---|---|---|---|---|
| GET /requests/lifecycle | 32.0 | 177.6 | 177.6 | 27.8 | 0 |
| GET /audit (every record) | 89.1 | 112.5 | 112.5 | 1430.2 | 0 |
| GET /audit/summary | 15.9 | 19.5 | 19.5 | 0.1 | 0 |
| GET /requests/pending (admin: all) | 16.9 | 23.0 | 23.0 | 60.5 | 0 |
| GET /requests/{id}/timeline (one request) | 19.9 | 23.9 | 23.9 | 1.5 | 0 |
