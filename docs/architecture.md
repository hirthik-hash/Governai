# GovernAI — Architecture

## What this system is

GovernAI is an access-governance engine built on a simple principle:
**AI (or any external decision input) can reason about a request, but
a deterministic Finite State Machine (FSM) makes the actual decision.**
No component can talk its way past the FSM's rules.

The system is composed of two independent state machines:

1. **GovernanceFSM** — tracks a single access request's lifecycle
2. **RecoveryFSM** — tracks overall system health, independent of any request

Both share one generic engine (`BaseFSM`) and one consistent architecture:
a list of `Transition` rules, each pairing a `from_state` / `to_state`
with a small, named, independently-testable condition function.

---

## GovernanceFSM — Request Lifecycle

### States

| State | Meaning |
|---|---|
| `IDLE` | No request yet |
| `REQUEST_RECEIVED` | Request has entered the system |
| `PARSING_REQUEST` | Being interpreted/classified |
| `CLARIFICATION_REQUESTED` | Ambiguous — waiting on the requester |
| `VALIDATING_ACCESS` | Checking clearance and risk |
| `AUTHORIZED` | Passed validation, about to be granted |
| `ESCALATION_REQUIRED` | Needs human approval |
| `HARD_DENIED` | Critical risk or blacklist — no override possible |
| `MANAGER_REVIEW` | Awaiting human decision |
| `ACCESS_GRANTED` | Access has been granted |
| `DENIED_FINAL` | Terminal — access permanently denied |
| `AUDIT_LOGGING` | Recording the granted decision |
| `CLOSED` | Terminal — request lifecycle complete |

`CLOSED` and `DENIED_FINAL` are the only terminal states — once reached,
`BaseFSM` refuses any further transition (`TerminalStateError`).
### Diagram

IDLE -> REQUEST_RECEIVED -> PARSING_REQUEST
| ^
(ambiguous) | | (clarified)
v |
CLARIFICATION_REQUESTED
|
(clarified) -> VALIDATING_ACCESS
|
+-------------------------+-------------------------+
| | |
(hard denial trigger) (authorized) (needs escalation)
v v v
HARD_DENIED AUTHORIZED ESCALATION_REQUIRED
| | |
v v (escalation sent)
DENIED_FINAL ACCESS_GRANTED v
| MANAGER_REVIEW
v | |
AUDIT_LOGGING (approved) (rejected/
| | timeout)
v v v
CLOSED ACCESS_GRANTED DENIED_FINAL

### Key rules

- **Authorization** requires `clearance >= required_clearance AND risk_score < 40`
  AND must not simultaneously satisfy hard-denial conditions.
- **Escalation** triggers when clearance is insufficient OR risk is `>= 40`,
  as long as it isn't a hard-denial case.
- **Hard denial** triggers on `risk_score >= 85` OR a blacklist match —
  this cannot be overridden by any clearance level, including the maximum.
- **Escalation cannot be skipped**: `ESCALATION_REQUIRED -> MANAGER_REVIEW`
  requires `escalation_sent = True` — a request cannot proceed until
  someone/something has actually sent the notification.
- **Manager review** resolves via `approval_token_valid` (grants access) or
  `rejected` / `timed_out` (denies, both routing to the same terminal state
  but distinguishable in the audit history by description).

---

## RecoveryFSM — System Health (Safe Mode)

### States

| State | Meaning |
|---|---|
| `SYSTEM_NORMAL` | Healthy, full operation |
| `DEGRADED_WARNING` | A failure was detected, not yet critical |
| `SAFE_MODE_ACTIVE` | Critical failure — restricted operation |
| `RESTORING` | Recovery signal received, confirming stability |

No state here is terminal — the entire point of this FSM is that it recovers.

### Diagram
SYSTEM_NORMAL --(unhealthy)--> DEGRADED_WARNING
| |
(critical) | | (recovered before critical)
v v
SAFE_MODE_ACTIVE SYSTEM_NORMAL
|
(recovery signal)
v
RESTORING
/
(confirmed) (fails again)
v v
SYSTEM_NORMAL SAFE_MODE_ACTIVE

### Key rule: the safe-mode gate

`SystemAwareRequestProcessor` (in `core/orchestrator.py`) is the only
point where the two FSMs interact. It does **not** merge them — it
simply refuses to let a request move from `AUTHORIZED` into
`ACCESS_GRANTED` while `RecoveryFSM.is_safe_mode()` is `True`, unless
the request is flagged `is_public_readonly`. This is the concrete
implementation of "deny sensitive operations, allow read-only public
access" during a system-health degradation.

---

## Shared engine: `BaseFSM`

Both FSMs are thin subclasses of one generic `BaseFSM` (introduced Day 15,
refactored from two near-identical implementations). `BaseFSM` owns:

- Candidate transition lookup from the current state
- Ambiguous-match detection (`AmbiguousTransitionError`) — a rulebook
  safety net, not just a runtime error
- Transition execution and timestamped history recording
- `run_until_stuck()` for chaining unconditional transitions

Subclasses supply only: their rulebook, their initial state, and
(for `GovernanceFSM` only) which states are terminal.

---

## Real bugs this design caught during development

Worth keeping on record — this is direct evidence of the FSM's
ambiguity-detection acting as a genuine safety mechanism, not just a
theoretical one.

### Bug 1: `is_authorized` didn't exclude hard-denial conditions

**Symptom:** A blacklisted, low-risk, high-clearance test case raised
`AmbiguousTransitionError` instead of hard-denying.

**Root cause:** `is_authorized` only checked `clearance >= required AND
risk < 40` — it never checked for a blacklist match. A blacklisted user
with low risk and high clearance satisfied *both* the hard-denial rule
and the authorization rule at once.

**Fix:** `is_authorized` now also requires `not is_hard_denied(ctx)`.

**Why it matters:** this was a real, silent security gap — without the
ambiguity check, rule ordering could have let a blacklisted user reach
`AUTHORIZED` depending on which condition happened to be checked first.
The FSM's refusal to guess is what surfaced it.

### Bug 2: Miscounted transition steps in a test assertion

**Symptom:** A test expected `VALIDATING_ACCESS -> AUTHORIZED` after
three `transition()` calls, but the third call only reached
`VALIDATING_ACCESS` itself.

**Root cause:** `PARSING_REQUEST -> VALIDATING_ACCESS` is itself a full
transition step; a fourth call is needed to resolve `VALIDATING_ACCESS`.

**Fix:** Added the missing `transition()` call before the assertion.

**Why it matters:** a reminder that off-by-one errors in *tests* are as
real a risk as bugs in the system under test — the FSM's explicit,
enumerable states made this easy to diagnose precisely because every
step is a named, inspectable state rather than an implicit one.

---

## Current test coverage

As of Day 16: **60 passing tests** across:
- Happy-path authorization (7)
- Escalation triggers, notification gating, manager outcomes (12)
- Hard denial triggers, lifecycle, rulebook integrity (10)
- Safe Mode FSM: warning resolution, escalation, restoration (15)
- Ambiguity/clarification loop (5)
- Invalid transition edge cases (5)
- Escalation timeout tracker (6)

## Not yet built (upcoming phases)

- Agent layer (Request Understanding, Access Validation, Security &
  Risk, Escalation, Audit, Failure Recovery, Policy Intelligence)
- Database persistence (currently everything is in-memory)
- FastAPI backend / REST endpoints
- Frontend (Next.js dashboard)
- Real health-check logic driving `RecoveryFSM` (currently only reacts
  to manually-passed `system_healthy`/`critical_failure` flags)

  ---

## Version History

### v0.1-fsm-core (Phase 1 complete — Days 1–19)

- Both FSMs fully implemented (`GovernanceFSM`, `RecoveryFSM`) on a
  shared `BaseFSM` engine
- Full request lifecycle: parsing, ambiguity/clarification loop,
  validation, authorization, escalation, manager review, hard denial,
  audit logging
- Safe Mode FSM: warning → safe mode → restoring → normal, with a
  safe-mode gate (`SystemAwareRequestProcessor`) blocking sensitive
  access during degradation
- Unified `DecisionLogger` capturing request transitions, system
  transitions, and safe-mode blocks
- `EscalationTimeoutTracker` scaffolding (clock-injectable, not yet
  wired to a real agent)
- CLI harness (`cli.py`) for manual scenario testing
- 69 passing tests, 96% line coverage across `fsm/` and `core/`
- Two real bugs found and fixed during testing (see "Real bugs this
  design caught" above) — most notably a blacklist/authorization
  rule overlap that the ambiguity-detection safety net caught before
  it could become a silent security gap

**Not yet built:** any of the 7 agents, database persistence, API
layer, frontend, or real health-check logic driving `RecoveryFSM`.

### v0.2-agent-layer (Phase 2 complete — Days 21–67)

- Six of seven agents built and tested: RequestUnderstandingAgent,
  AccessValidationAgent, SecurityRiskAgent (all 6 risk factors),
  EscalationAgent, AuditComplianceAgent, FailureRecoveryAgent
- RequestPipeline orchestrator formalizing the six-agent chain,
  with `submit_request()` and `resolve_escalation()` as its public
  interface
- FailureRecoveryAgent gives RecoveryFSM (frozen since Day 9) its
  first genuine health signal after 45 days of manual-flag-only testing
- Full compliance reporting layer: AuditRecord compilation, JSON/CSV
  export, filter/sort/summary, cross-validated against DecisionLogger
  across realistic multi-request sessions
- Real role-override, timeout-resolution, and stateful-risk-factor
  persistence all verified through the pipeline's public interface,
  not just at the individual-agent level

**Deferred to Phase 4:** Agent 7 (Policy Intelligence), which depends
on Ollama integration not yet built.

**Deferred to Phase 3:** real database persistence (pending requests
currently live in an in-memory dict), real session/JWT validation,
real API layer exposing `RequestPipeline` over HTTP.

---

## Phase 5 - Frontend and read-only governance views

Status: complete. The Next.js app in `frontend/` is a thin client over the FastAPI backend. It never decides anything: every decision still comes from the FSM, and every AI feature is advisory.

### Running it

- Redis: `docker compose up redis -d` from the repo root.
- Backend: from `backend/`, `python -m uvicorn api.bootstrap:build_app --factory --host 127.0.0.1 --port 8001`.
- Frontend: from `frontend/`, `npm run dev`, then open http://localhost:3000. The backend allows only that origin. Set `NEXT_PUBLIC_API_URL` in `frontend/.env.local`.
- Demo users are user-001 to user-024. The shared development password is the `DEMO_USER_PASSWORD` setting, and user-007 (the CISO) is the only admin.

### Pages

| Route | Page | Who can use it |
|---|---|---|
| `/` | Overview | everyone (admins see more) |
| `/requests/new` | New request | everyone |
| `/approvals` | Escalation center | approvers and admins |
| `/lifecycle` | Workflow lifecycle | everyone sees their own, admins see all |
| `/console` | Governance console and FSM diagram | the request's owner, or an admin |
| `/explain` | Explainability center | the request's owner, or an admin |
| `/audit` | Audit log | admins |
| `/security` | Security and anomalies | admins |
| `/policy` | Policy Q&A | everyone |
| `/policy/library` | Policy library | admins |
| `/agents` | Agent monitoring | admins |
| `/system` | System health | admins |
| `/settings` | Settings and theme | everyone |

### API routes the frontend uses

- Public: `GET /healthz`, `POST /auth/login`.
- Signed in: `GET /auth/me`, `POST /requests`, `GET /requests/pending`, `POST /requests/{id}/resolve`, `GET /requests/{id}/timeline`, `GET /requests/lifecycle`, `GET /fsm/definition`, `POST /policy/ask`, `GET /policy/explanations/{id}`.
- Admin only: `GET /audit`, `GET /audit/summary`, `GET /system/health`, `POST /system/health/evaluate`, `POST /policy/conflicts`, `GET /policy/documents`, `POST /policy/documents`, `DELETE /policy/documents/{id}`, `GET /agents`.

### Design rules kept

- AI is advisory only. An AI outage never changes system health: Agent monitoring reports the AI server separately from the health state machine.
- The FSM diagram is drawn from `GET /fsm/definition`, so it cannot drift from the rulebook.
- The timeline and lifecycle routes never return the decision log's context snapshots, which hold risk inputs.
- A request that is not yours returns the same 404 as one that does not exist.
- The database health check is real: it runs a test query through the app's session factory.

### Known gaps, carried to later phases

- Pages refresh manually. There are no push updates yet (Phase 6, WebSocket).
- There are no browser end-to-end tests yet (Phase 6, Playwright). The frontend is checked by lint, build and manual walkthroughs.
- The login token lives in `sessionStorage`, which scripts on the page can read. An httpOnly cookie would need backend and CSRF work.
- The shared demo password and the demo users are for development only.
- `GET /requests/lifecycle` reads the whole decision log on each call, which is fine at this scale.
- Policy retrieval is keyword overlap, not embeddings.
---

## Phase 6 - Live updates and end-to-end tests

Status: complete.

### Live updates

- The backend serves a WebSocket at `/ws`. The client sends its access token as the first message (never in the URL), within a few seconds. The server also checks the browser's Origin against the CORS allow-list, so another website cannot open the socket with a logged-in browser.
- An event is a hint: a topic (`requests` or `system`), an action, and a request id. It carries no decision data. The page refetches through the normal REST routes, so every permission check stays where it already was.
- Each event is delivered only to its audience: the request's owner, its approver, and admins (system events go to admins only). Nobody else learns another person's request id.
- The pipeline announces a change after it has been saved, once per submit or resolve, and an announcement failure can never affect a decision. Health evaluations that change the system state are announced too.
- Every 25 seconds the server re-checks the token and sends a ping, so an expired session or a changed role closes the socket. A client that falls behind gets a single resync message instead of a growing backlog.
- In the app, one shared connection feeds `useLoad` and `useLoadWith`. Bursts of events merge into one refetch, the previous data stays on screen while it refreshes, and the connection reconnects with backoff and refetches everything after a gap. The sidebar shows whether live updates are on.

### End-to-end tests

- `npm run e2e` (in `frontend/`) runs a Playwright suite against its own backend (port 8011, empty SQLite file, Redis database 1) and a production frontend build (port 3100). It covers sign-in and roles, the request and approval flow, the admin views, the theme toggle, and the live-update behaviour including who does not receive an event.
- Stop `npm run dev` first, because the e2e frontend build shares the `.next` folder.

### Known gaps

- The event hub lives inside one backend process. Running several workers would need the events relayed between them, for example through Redis pub/sub.
- Changes to the policy library are not announced; those pages refresh manually.
- The e2e suite does not cover AI answers, because they need a running Ollama model.
