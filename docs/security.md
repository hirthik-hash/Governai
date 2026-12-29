# GovernAI - Security review

Phase 7. Written from a review of the code and a scan of its dependencies, not from a penetration test.
Findings are marked fixed, accepted (with the reason), or open.

## Principles the design already follows

- The FSM decides. AI output is advisory and never reaches a decision. A prompt-injection attack on the
  policy assistant can change what it says, not what anybody is granted.
- Authentication is verified on every request. The caller's API role is looked up fresh each time, never
  read from the token, so a role change or a deleted user takes effect at once.
- Tokens use an explicit algorithm allow-list and require exp, iat, sub and iss. The signing secret must be
  at least 32 characters, and the app refuses to start outside a local environment with the public
  development secret.
- Passwords are hashed with Argon2id. Sign-in spends the same time whether or not the user exists, fails
  with one message, and caps the length of what it will hash.
- A request that is not yours returns the same 404 as one that does not exist, so request ids are not
  revealed. Timelines and live events never include the decision log's context snapshots.
- Request bodies reject unknown fields. CORS lists explicit origins, never a wildcard, and allows no
  credentials. WebSocket connections check the browser's Origin and authenticate with the first message,
  never with a token in the URL.
- Error responses from the AI layer never include internal addresses.
- No secrets or local databases are tracked in git. The only tracked file that looks like one is
  backend/.env.example, which holds the public demo values.

## Findings fixed in this phase

| Finding | Risk | Fix |
|---|---|---|
| Sign-in had no throttling, so passwords could be guessed without limit | High | Failed sign-ins are counted per (address, user id) and per address in Redis. Five failures per user and thirty per address in 15 minutes give 429 with Retry-After, before any hashing. Successes reset the count. |
| Demo users, the demo password and the public development signing secret were allowed in any environment not named exactly "production", so a value such as "prod" or "Production" would have shipped them | High | Only APP_ENV development or test (any capitalisation) is treated as local. Every other value gets no demo data and no API docs, and refuses to start with the development signing secret. |
| Dependencies with known vulnerabilities (see below) | High | Upgraded, then re-scanned. |
| AI-backed and submit routes were unthrottled, so one user could queue unlimited slow model calls | Medium | Per-user per-minute allowances: 20 for AI routes, 60 for access requests. |
| Policy uploads were limited only by file size, so a crafted DOCX or PDF could exhaust memory | Medium | Limits on PDF pages, DOCX parts and unpacked size (checked before parsing), paragraph count and paragraph length. |
| No ceiling on request body size | Medium | 1 MB for ordinary requests, 11 MB for the upload route, enforced before the body is read. |
| Request fields had no length limits and request ids no format | Low | Length caps on every free-text field and a character set for request ids. |
| No security headers on the API or the web app | Low | nosniff, no-frame, no-referrer and no-store on the API. A content security policy, frame, referrer and permissions headers on the web app, and X-Powered-By removed. |
| The interactive API docs were served in every environment | Low | Docs and the OpenAPI document are served only in a local environment. |

If the rate-limit store (Redis) is unreachable, limiting lapses and the problem is logged, rather than
locking everyone out. That is a deliberate availability trade-off.

## Dependency audit

Scanned with npm audit and pip-audit on the day this phase was reviewed.

| Package | Found | Why it matters here | Action |
|---|---|---|---|
| Next.js 16.3.4 | 17 advisories, one critical, including remote code execution paths | A self-hosted Next.js server exposes an image optimizer by default even when no page uses images | Upgraded to 16.5.1 |
| pypdf 6.19.0 | 18 advisories | Parses uploaded policy PDFs (admin only) | Upgraded to 6.21.4 |
| PyJWT 2.14.0 | 2 advisories | Verifies every login token | Upgraded to 2.15.0 |
| Pillow 12.3.0 | 42 advisories | Installed only as a dependency of reportlab, which the tests use to make PDFs. No upload path uses it. | Upgraded to 13.0.0 |
| certifi 2026.7.22 | 1 advisory | CA bundle for outgoing HTTPS | Upgraded to 2026.10.18 |
| cross-spawn, brace-expansion, minimatch, source-map-js, sharp | Development tooling and the build chain, not reachable by users | | Updated within their allowed versions by npm audit fix (never --force) |

Advisories appear over time. Re-run `npm audit --omit=dev` in frontend and
`pip-audit -r backend/requirements.txt --no-deps` (and the same for backend/requirements-dev.txt) before each release.

## Accepted risks, and why

- The login token is kept in sessionStorage, which any script running on the page can read. The content
  security policy and the absence of user-supplied HTML reduce that risk, but an httpOnly cookie would be
  safer and needs backend and CSRF work.
- Tokens last 60 minutes and cannot be revoked early. A stolen token works until it expires. A token
  version or deny-list is the usual remedy.
- The content security policy allows inline scripts, because Next.js and the theme script need them. A
  nonce-based policy would be stricter.
- Rate limits count the address the server sees. Behind a reverse proxy every client looks like the proxy
  until trusted forwarding headers are configured. Do that when deploying.
- Fixed rate-limit windows let a client fit up to twice the allowance across a window boundary.
- The live-update hub lives in one process, so the app must run as a single worker.
- Demo users and the demo password exist whenever APP_ENV is development or test. They never exist
  elsewhere.

## Open items for deployment

- Serve everything over HTTPS, with HSTS.
- Configure trusted proxy headers so rate limits see real client addresses.
- Start uvicorn with a small --ws-max-size (a few kilobytes): the default allows 16 MiB in an
  unauthenticated first WebSocket message.
- Decide on token revocation and a nonce-based content security policy.
## Audit results after the upgrades

Re-scanned on 13 December 2026:

- npm audit, production dependencies: no known vulnerabilities
- npm audit, everything: no known vulnerabilities
- pip-audit of backend/requirements.txt: no known vulnerabilities

## Accounts in a real deployment

- A production backend has no demo users and no demo password. People are created by an administrator with
  manage.py, and their passwords are set by an administrator: they are asked for without echo or generated, and
  never read from a file.
- There is no self-service password reset (signed-in people can change their own password on the Settings page), so a forgotten password means an administrator runs
  manage.py set-password. Tokens last 60 minutes and cannot be revoked early (see the accepted risks above).
- manage.py needs access to the database, so it is a tool for whoever operates the server. It is not exposed over
  the network.

## Administration in the web app (Phase 9)

- The /admin routes are administrator-only. They add and edit people and resources and never delete either, because
  past decisions refer to them.
- Every change is written to an append-only table (admin_actions) in the same transaction as the change (except password changes and resets, which are saved just before their log entry): who, what,
  when, and the values before and after. A password reset or change is recorded as the fact that it happened, never
  with the password or a hash. The log is append-only at the application level; real enforcement needs database
  privileges, as for the audit ledger.
- An administrator cannot change their own administrator role or block themselves, so the last administrator cannot
  be removed through the web app.
- A role change takes effect on the very next request, because roles are read from the database each time. Blocking a person denies their next resource request, but a blocked person can still sign in, and a blocked approver or administrator can still approve or use the administrator pages. This is a known limit. A password reset or change does not end sessions that already exist: a token stays valid until
  it expires (up to 60 minutes), because tokens cannot be revoked early (see the accepted risks above).
- Changing your own password needs the current one. A wrong current password counts as a failed sign-in and falls
  under the same lockout, so a stolen token cannot be used to guess the password.
- Passwords reach the server once and are shown once when generated. They are never stored in clear text, logged or
  written to the activity log. In a real deployment they travel over HTTPS.

## Advisories found by the dependency audit

- **pypdf** was upgraded from 6.21.4 to 7.2.0 to fix CVE-2026-150312. It parses the policy PDFs that administrators
  upload, so this one mattered. The policy-ingestion tests, which use real PDF files, pass on the new version.
- **Pillow (development only) is ignored for now.** pip-audit reports CVE-2026-137940 against Pillow 13.0.0, and no
  fixed Pillow has been released. Pillow is installed only as a dependency of reportlab, which the tests use to make
  PDF files. It is in backend/requirements-dev.txt and not in requirements.txt, so it is not in the production
  image, and the tests draw no images. The continuous-integration audit therefore ignores this one advisory (the
  --ignore-vuln flag in .github/workflows/ci.yml). The next line of that step still lists it without failing, so the
  build log shows when a fix exists. Remove the flag then. Running the audit by hand on the development file needs
  the same flag until that day.