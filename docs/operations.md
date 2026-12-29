# GovernAI - Running the backend

Phase 7. How to run the backend so it behaves well under a process manager or a load balancer.

## Start command

From backend/, with the project's venv:

    python -m uvicorn api.bootstrap:build_app --factory --host 0.0.0.0 --port 8001 \
        --ws-max-size 4096 --timeout-graceful-shutdown 15 \
        --proxy-headers --forwarded-allow-ips <the reverse proxy's address>

- Always one worker. The live-update hub, the lifecycle index and the in-memory trackers live inside one process.
- --ws-max-size 4096 caps a WebSocket message at 4 KB (the default is 16 MiB), which matters because the
  first message arrives before anyone is signed in.
- --proxy-headers with --forwarded-allow-ips makes the rate limits see each caller's real address instead of the
  proxy's. Without them, every caller behind a proxy shares one sign-in budget.
- Redis must be running before the backend starts, or it refuses to start.

## Settings (environment variables or backend/.env)

| Setting | Meaning |
|---|---|
| APP_ENV | Only development or test (any capitalisation) counts as local. Any other value gets no demo users, no demo password and no API docs, and the backend refuses to start with the public development signing secret. |
| JWT_SECRET_KEY | The signing secret. A private value of at least 32 characters. |
| DATABASE_URL | The database. SQLite by default. |
| REDIS_URL | Redis, used for locks, shared system state and rate limits. |
| CORS_ALLOWED_ORIGINS | A JSON list of the browser origins allowed to call the API and open the WebSocket. Never "*". |
| SQLITE_JOURNAL_MODE | WAL (the default) or DELETE. |
| SQLITE_SYNCHRONOUS | FULL (the default: every commit is durable) or NORMAL (faster, but the last commits can be lost in a power cut). |
| RATE_LIMIT_* | Sign-in lockout and the per-user allowances on AI and request routes. |
| OLLAMA_BASE_URL, OLLAMA_MODEL | The local AI model. Optional: only the policy features need it. |

## Probes

- GET /healthz: the process is up. It answers even if the database is down.
- GET /readyz: the process can do its job. It checks the database and Redis, returns 200 with
  {"ready": true, "failing": []}, or 503 naming the checks that failed. It never says why, because the reason can
  hold addresses. The AI model is deliberately not checked: it is advisory, so its absence must not take the
  service out of rotation.

Point a load balancer's health check at /readyz and a process supervisor's liveness check at /healthz.

## Logs

Every log line reads: time | level | request id | logger | message. Every HTTP response carries an X-Request-ID
header, and the same id is on every log line written while that request was handled, so a caller who quotes the
header gives you the exact lines. A caller may supply its own id (1 to 64 letters, digits or . _ : -); anything
else is replaced. Logs go to the console and to backend/logs/governai.log (5 MB, three old files kept).

## Shutdown

On SIGINT or SIGTERM uvicorn stops accepting connections, closes the open WebSockets (the web app reconnects by
itself), waits up to --timeout-graceful-shutdown for requests in flight, and then the app releases its database
connections and its Redis connection.

## Backups with WAL

In WAL mode the database lives in three files: the .db file, a -wal file and a -shm file. Back up all three
together while the backend is stopped, or use SQLite's own backup command (sqlite3 governai.db ".backup copy.db"),
which is safe while it runs. WAL does not work on a network drive.

## Known limits

See docs/performance.md (request throughput, the full audit list) and docs/security.md (what is accepted and
what remains open for deployment).

## Users and passwords

A production backend starts with nobody in it. Create people with manage.py, which works on the database named by
DATABASE_URL and may run while the backend is running:

    python manage.py provision FILE [--generate-passwords]
    python manage.py init-admin --id ID --name NAME --department DEPT --role ROLE [--generate]
    python manage.py set-password USER_ID [--generate]
    python manage.py set-role USER_ID user|admin
    python manage.py list-users

In Docker, run them with: docker compose exec backend python manage.py ... (see docs/deployment.md, section
Production). Passwords are asked for without echo, or generated and shown once. They are stored only as Argon2
hashes, and list-users never prints a hash.

## Managing people in the web app

Administrators can also add and edit people and resources, block people, make administrators and reset passwords on
the People and Resources pages, and see every change on the Admin activity page. manage.py remains the way to create
the very first administrator on a new deployment.

## A production database must not hold the demo accounts

The demo accounts (user-001 to user-024, with user-007 an administrator) share a published password. With
APP_ENV=production, start-up refuses a database that contains any of them, so a demo volume cannot be reused by
mistake. Start from an empty database and create the first administrator with manage.py. If you must use the IDs
user-001 to user-024 for real people, choose other IDs: the guard cannot tell them from the demo accounts.