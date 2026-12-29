# GovernAI - Demo walkthrough

About 12 minutes. Adjust the wording to what you see on screen: this is written from how the system behaves, not
from the exact labels of every button.

## Before you start

1. Start the stack: `.\deploy\demo.ps1 up` (the first run takes several minutes).
2. Add the example requests: `.\deploy\demo.ps1 story`.
3. Optional, for the policy assistant: start Ollama on the same computer with the model pulled.
4. Open http://localhost:8080 in a normal window, and keep a private window ready for a second user. Two windows are
   what make the live updates visible.

To start over: `.\deploy\demo.ps1 reset`, then `up`, then `story`.

## The accounts

Every demo user has the same public password: `Demo-Passw0rd-Change-Me`.

| User | Who | Use it to show |
|---|---|---|
| user-001 | A regular user | A request that is granted at once |
| user-003 | A requester whose finance requests need approval | An escalation |
| user-004 | The approver for user-003 | Approving, from the Escalation center |
| user-007 | James Whitfield, the CISO, the only admin | Every admin page |
| user-009 | On the blacklist | A hard denial |
| user-017 | Hannah Berg | A user who exists only in the demo data |

## The walkthrough

### 1. The easy path (1 minute)

Sign in as user-001. Open New request and ask for "Employee Handbook". It is granted immediately, and the timeline
lists every step it went through.

Say: every request passes through the same state machine, even the easy ones, and every step is recorded.

### 2. The system asks instead of guessing (1 minute)

Still as user-001, ask for just "Employee". It matches three resources, so the form asks you to choose.

Say: it never guesses between resources. An ambiguous request is sent back, not decided.

### 3. A request that needs approval (3 minutes)

Sign in as user-003 in the normal window. Ask for "Q4 Financial Report". The request waits for approval, and its
timeline shows 5 steps. Leave this page open.

In the private window, sign in as user-004 and open the Escalation center. Approve the request.

Back in the first window, the status changes on its own, without a refresh, and the timeline now shows 8 steps.

Say: the request was routed to the right approver, the approval is part of the record, and the requester sees the
outcome live.

### 4. A hard denial (1 minute)

Sign in as user-009 and request anything. It is denied, with the reason, and nothing can override it.

Say: a blacklisted user is refused by a hard rule, not by a model's opinion.

### 5. The admin tour (4 minutes)

Sign in as user-007 and visit, in this order:

- **Overview**: the counts, and the live indicator.
- **Audit log**: every decision, newest first.
- **Workflow lifecycle**: every request by stage, including the one still waiting.
- **Governance console**: the state machine drawn from the rulebook, with a request's path through it.
- **Security and anomalies** and the **Explainability center**: what was flagged, and why each decision came out as it did.
- **Agent monitoring**: the seven agents. The AI model's status is reported separately, so a model outage never
  degrades system health.
- **System health**: a real database check, not a placeholder.
- **People**, **Resources** and **Admin activity**: add a person, block them and watch their next request be denied,
  change a resource's sensitivity, and see each change recorded with its before and after values. Nothing is ever
  deleted.

### 6. The policy assistant (optional, 2 minutes)

As user-007, upload a short policy PDF or Word file in the Policy library, then ask a question about it in Policy
Q&A. This needs Ollama.

Say: the answer is advice. It never changes what the state machine decides, and if the model is down the rest of
the system carries on.

## If someone asks

- **Is the AI deciding who gets access?** No. The state machine decides. The model only explains policy text.
- **What if the model is unavailable?** The policy assistant says so. Requests, approvals and the audit log are
  unaffected.
- **How is it protected?** Argon2 password hashing, sign-in lockout and rate limits, size limits on uploads and
  requests, security headers, and a clean dependency audit. See docs/security.md for what is fixed and what is
  accepted.
- **How fast is it?** About 20 to 40 granted requests per second on one laptop, one request at a time, and the lifecycle list went from
  1.1 seconds to 32 milliseconds at 2,000 records. See docs/performance.md.
- **How is it tested?** 1,464 backend tests and 31 browser tests that sign in as real users.
- **Can it run for real?** The demo is deliberately local. See docs/deployment.md for what a real deployment still
  needs.