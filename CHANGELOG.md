# Changelog

## v1.1.1: Fixes from a fresh-clone check and an outside review

- The default AI model is now mistral:7b-instruct everywhere. The code said llama3 while the example settings, the
  Docker setup and the documentation said Mistral, so a fresh clone without a settings file got a 404 from Ollama on
  every AI call. Tests now keep the three in agreement.
- Fixed a start-up crash when the machine's proxy settings (a proxy plus a bracketed [::1] in NO_PROXY) confused the
  HTTP client. The AI client no longer reads proxy settings.
- The Resources and Admin activity tables scroll sideways on a phone instead of squeezing their columns.
- The live-model tests now skip, with a message, when Ollama is running but the configured model is not pulled,
  instead of failing.
- The documentation now says what the system does and does not do: current test counts, who can change a password,
  what blocking affects, and the performance figure's one-request-at-a-time caveat. The README has a Known limits
  section.
- The root docker-compose.yml starts only Redis, and only on 127.0.0.1. The unused Postgres service, with its fixed
  password, is gone.
- The sidebar links and the Sign out button are at least 44 pixels tall on a phone, and the People table scrolls
  sideways like the other tables.
- Production start-up now refuses a database that contains the public demo accounts (their password is published), so a
  demo volume cannot be reused in production by mistake.
- The System health page tells an ordinary user it is for administrators, instead of showing "Forbidden".

## v1.1: Administration in the web app

- Dependencies: pypdf upgraded to 7.2.0 (a security advisory). One development-only advisory (Pillow, no fix released
  yet) is ignored in continuous integration and documented in docs/security.md.

- Administration in the web app: People and Resources pages (add, edit, block, administrator role, password reset;
  nothing is deleted), an Admin activity page backed by an append-only log, and a "change your password" card on
  Settings. New routes under /admin and POST /auth/change-password.
- PATCH and PUT are allowed for browsers across origins.

- README screenshots, captured from demo data by `npm run screenshots` (its own Playwright configuration and test,
  separate from the 20 end-to-end tests).

## v1.0: Phase 8, documentation and deployment

- Docker images for the backend and the web app, and a demo stack behind a Caddy proxy that serves both from one
  address (`deploy/demo.ps1`, with a `story` command that adds example requests).
- A continuous-integration workflow: backend tests and audit, frontend lint, build and audit, and the browser suite.
- The backend dependency list is split into runtime and development files, and `check_imports.py` proves the
  runtime list is complete. The production image no longer ships test tools.
- Documentation: README, deployment guide, demo walkthrough.
- `backend/manage.py`: create the first people, resources and administrators of a real deployment from an
  organisation file (`provision`, `init-admin`, `set-password`, `set-role`, `list-users`). Passwords are asked for
  or generated, never read from a file.
- A production compose override (`deploy/docker-compose.production.yml`): production mode, your own domain, HTTPS
  with automatic certificates, and an HSTS header.

## v0.7-hardened: Phase 7, hardening

- Security: sign-in lockout and per-user rate limits, caps on bodies, fields and uploads, security headers and a
  content security policy, interactive API docs only in a local environment, and demo data, the demo password and
  the development signing secret only in a development or test environment. All dependency advisories fixed and
  re-audited clean. See docs/security.md.
- Performance: baselines measured with `backend/perf/loadtest.py`. SQLite now runs in WAL mode with durable
  commits (about 1.8 times the write throughput), and the request lifecycle list reads an in-memory index (from
  1.1 seconds to tens of milliseconds at a few thousand records). See docs/performance.md.
- Reliability: a readiness probe (`/readyz`), a request id on every response and log line, shutdown steps that
  release the database and Redis, and an operations guide (docs/operations.md).

## v0.6-realtime: Phase 6, live updates

- A WebSocket channel that announces changes to the people involved, authenticated by its first message, with
  origin checks, heartbeats and automatic reconnection in the web app.
- A Playwright end-to-end suite that signs in as real users and covers requests, approvals, admin pages and live
  updates.

## v0.5-frontend: Phase 5, the web app

- A Next.js web app with every page: sign-in, profile, new request, approvals and the escalation center, audit
  log, lifecycle, governance console with the state machine drawn from the rulebook, security and anomalies,
  explainability, policy Q&A, policy library, agent monitoring, system health and settings (system, light or dark
  theme).
- A typed API client, role-based navigation, and read-only backend routes for the console, timelines, lifecycle
  and agents.
- A real database health check in the system-health state machine.

## Phases 1 to 4: the backend

- The state-machine core, six cooperating agents plus an orchestrator, the FastAPI service with database
  persistence, JWT authentication and Redis, and the policy-intelligence agent backed by a local Ollama model.