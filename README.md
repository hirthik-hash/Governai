# GovernAI

GovernAI decides who may have access to what, and keeps a record of why. A person asks for a resource, such as
the Q4 Financial Report. A set of finite-state machines and rule-based agents decides whether to grant it, deny
it, or send it to an approver. A local language model answers questions about the written policies, but it only
advises: it can never change a decision.

Backend: FastAPI, finite-state machines, SQLite, Redis. Web app: Next.js. Policy assistant: Ollama.

## What it does

- **Decides access requests.** Every request goes through the same state machine, and every step of it is recorded. A question that only asks which resource you mean is answered before the state machine starts, so it is not part of that record.
  An ambiguous resource name is sent back for clarification instead of being guessed. A blacklisted user is
  refused by a hard rule. A request that needs sign-off is routed to a designated approver, and the approval is
  part of the record.
- **Keeps an audit ledger.** An audit log, a workflow lifecycle view, an explainability center, and security and
  anomaly views show what was decided and why.
- **Watches its own health.** A system-health state machine and a safe mode stop decisions when the system is
  not fit to make them. The AI model's status is reported separately, so a model outage never degrades the
  rest of the system.
- **Answers questions about policy.** Administrators upload policy PDFs and Word files to a library, and people
  ask questions about them in plain language. This part needs a running Ollama model.
- **Updates live.** Approvals and decisions appear in other people's browsers as they happen.
- **Administers itself.** Administrators add and edit people and resources, block people, manage administrators and
  reset passwords from the web app, and every change is recorded in an append-only activity log. Everyone can
  change their own password.
- **Separates roles.** Users see their own requests, approvers see what is routed to them, and administrators
  see everything, including agent monitoring and system health.

## Screenshots

Captured from the demo data by the browser-test tooling. Run `npm run screenshots` in `frontend/` to regenerate them.

| Overview | Overview in dark mode |
|---|---|
| ![Overview](docs/images/01-overview.png) | ![Overview in dark mode](docs/images/02-overview-dark.png) |

| Escalation center | Audit log |
|---|---|
| ![Escalation center](docs/images/03-escalation-center.png) | ![Audit log](docs/images/04-audit-log.png) |

| Workflow lifecycle | Governance console and the state machine |
|---|---|
| ![Workflow lifecycle](docs/images/05-workflow-lifecycle.png) | ![Governance console](docs/images/06-governance-console.png) |

| Security and anomalies | Explainability center |
|---|---|
| ![Security and anomalies](docs/images/07-security-and-anomalies.png) | ![Explainability center](docs/images/08-explainability.png) |

| Agent monitoring | System health |
|---|---|
| ![Agent monitoring](docs/images/09-agent-monitoring.png) | ![System health](docs/images/10-system-health.png) |

| A request that is granted | An ambiguous request: which resource is meant? |
|---|---|
| ![A granted request](docs/images/11-request-granted.png) | ![Clarifying an ambiguous request](docs/images/12-request-clarification.png) |

| People: add, edit, block, reset a password | Resources: add and edit |
|---|---|
| ![People](docs/images/13-people.png) | ![Resources](docs/images/14-resources.png) |

| Admin activity: every change, with before and after | Change your own password |
|---|---|
| ![Admin activity](docs/images/15-admin-activity.png) | ![Change your password](docs/images/16-change-password.png) |

## Try it

You need Windows PowerShell and Docker Desktop.

```powershell
.\deploy\demo.ps1 up       # builds and starts the demo (the first run takes several minutes)
.\deploy\demo.ps1 story    # adds a few example requests
```

Open http://localhost:8080. Sign in as `user-007` (administrator) or `user-001` (regular user) with the public
demo password `Demo-Passw0rd-Change-Me`. The demo is deliberately local: it listens on `127.0.0.1` only and must
never be exposed to a network. A 12-minute walkthrough is in [docs/demo.md](docs/demo.md). Stop it with
`.\deploy\demo.ps1 down`, or delete its data with `.\deploy\demo.ps1 reset`.

## Run it for real

The demo uses demo users and a public password. A real deployment runs with `APP_ENV=production`, which creates
nobody: you create your people with the provisioning tool (`manage.py`) and serve the stack on your own domain over
HTTPS. See [docs/deployment.md](docs/deployment.md#production).

## How it works

```mermaid
flowchart LR
    Browser --> Proxy["Caddy proxy"]
    Proxy -->|"/"| Web["Next.js web app"]
    Proxy -->|"/api"| API["FastAPI backend"]
    API --> Pipeline["Request pipeline: state machines and agents"]
    Pipeline --> DB[("SQLite: users, ledger, decision log")]
    API --> Redis[("Redis: locks, shared state, rate limits")]
    API -.->|"advice only"| Ollama["Ollama: policy assistant"]
    API -->|"live updates"| Browser
```

The backend runs one process on purpose: the request pipeline is serialized, which keeps its in-memory state
consistent without locks. See [docs/architecture.md](docs/architecture.md) for the design and
[docs/performance.md](docs/performance.md) for what that costs.

## Develop

Backend (Python 3.14):

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt -r requirements-dev.txt
cd ..
docker compose up redis -d                       # Redis is required
cd backend
python -m uvicorn api.bootstrap:build_app --factory --host 127.0.0.1 --port 8001
```

Web app (Node 22), in another terminal:

```powershell
cd frontend
npm install
# create frontend\.env.local containing:  NEXT_PUBLIC_API_URL=http://127.0.0.1:8001
npm run dev
```

Open http://localhost:3000 (use `localhost`, not `127.0.0.1`, so the browser's cross-origin rules are met). In a
development environment the demo users exist, with the demo password above.

Tests:

```powershell
cd backend;  python -m pytest -q     # about 1,460 tests; 13 need a real service (a running Ollama model with mistral:7b-instruct pulled, or Redis) and skip themselves without it
cd frontend; npm run lint
cd frontend; npm run e2e             # 31 browser tests; stop "npm run dev" first
```

## Project layout

| Folder | Contents |
|---|---|
| `backend/` | The API (`api/`), state machines (`fsm/`), agents (`agents/`), policy AI (`ai/`), authentication (`auth/`), the request pipeline (`core/`), seed data (`data/`), the database layer (`database/`), tests (`tests/`) and the load-test tool (`perf/`) |
| `frontend/` | The Next.js app: pages (`app/`), components, the API client and live updates (`lib/`), and the Playwright suite (`e2e/`) |
| `deploy/` | The Docker Compose demo stack, the Caddy configuration and the demo scripts |
| `docs/` | Architecture, security, performance, operations, deployment and the demo walkthrough |
| `.github/` | The continuous-integration workflow |

## Documentation

| Document | What it covers |
|---|---|
| [docs/architecture.md](docs/architecture.md) | How the system is built |
| [docs/security.md](docs/security.md) | What was reviewed, what was fixed, what is accepted and what remains open |
| [docs/performance.md](docs/performance.md) | Measured throughput and latency, and the changes they led to |
| [docs/operations.md](docs/operations.md) | Start command, settings, probes, logs, shutdown and backups |
| [docs/deployment.md](docs/deployment.md) | The Docker stack, HTTPS, and what a real deployment still needs |
| [docs/demo.md](docs/demo.md) | A 12-minute demo walkthrough |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each release |

## Security, performance and reliability

- Argon2 password hashing, sign-in lockout, rate limits on sign-in and on the AI and request routes, size limits
  on bodies, fields and uploads, strict security headers and a content security policy. Production dependencies
  audit clean.
- WAL-mode SQLite with durable commits by default. About 20 to 40 granted requests per second on one laptop, one request at a time, and
  the lifecycle list stays in the tens of milliseconds at a few thousand records.
- A readiness probe (`/readyz`), a request id on every response and every log line, and a clean shutdown.

## Status

| Release | Contents |
|---|---|
| `v0.5-frontend` | The web app: every page, the full typed API client, roles and navigation |
| `v0.6-realtime` | Live updates over WebSocket, and the Playwright end-to-end suite |
| `v0.7-hardened` | The security review and fixes, performance baselines and fixes, readiness, request ids |
| `v1.0` | Docker packaging, the demo stack, continuous integration, documentation, and a production stack with a user-provisioning tool (`manage.py`) |
| `v1.1` | Administration in the web app: People, Resources and Admin activity pages, changing your own password, README screenshots |
| `v1.1.1` | Fixes from a fresh-clone check and an outside review: the AI model default, proxy-proof AI client, no demo accounts in production, honest documentation with a Known limits section |

## Known limits

GovernAI is tested and works end to end, but it is not finished. These are the limits that matter most, so you do
not have to find them yourself. They are listed roughly in the order they are planned to be fixed.

- **A decision is saved in several small database writes, not one.** If the disk fails at the wrong moment, a decision
  can be left half recorded. Making it one transaction is the first planned fix.
- **An approval is judged on the facts at the time of the request.** If the requester is blocked, or the resource is
  made more sensitive, while a request waits, the approver can still grant it on the old facts.
- **Blocking stops a person's requests, not their sign-in.** A blocked person can still sign in, and a blocked
  approver or administrator can still approve or use the administrator pages.
- **A late approval is allowed.** The 30-minute escalation window is a reminder, not an expiry: an approver can still
  decide after it has passed. Whether that should change is an open decision.
- **Some risk factors never fire.** Repeated failures, rapid succession and geographic anomaly are built and tested,
  but the application does not feed them yet, so scores come from the other three factors and only a blocked person
  is hard-denied.
- **Sign-in lockout can be raced.** Parallel wrong guesses can be checked before the five-attempt limit engages, and a
  burst from one address uses up that address's budget for everyone behind it.
- **Safe mode is evaluated when an administrator asks for it.** There is no scheduled check yet.
- **Sign-ins are not revoked by a password change.** After a password reset or change, a sign-in that already exists
  stays valid until it expires (up to 60 minutes).
- **The audit trail is append-only in the application, not tamper-evident.** Someone with access to the database file
  could change history without a trace.
- **One backend process.** Live updates, parked approvals and locks are per process. Run exactly one.
- **Not yet verified:** production HTTPS with a real domain certificate, Ollama reached from inside a container, a
  backup and restore rehearsal, load beyond about 300 live connections and 2,500 records on one laptop, and upgrading
  an existing database to a newer schema (there are no migrations yet).

## License

MIT. See [LICENSE](LICENSE).
