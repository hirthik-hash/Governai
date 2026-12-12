# GovernAI - Security review

Phase 7. Written from a review of the code, not a penetration test. Findings are marked fixed,
accepted (with the reason), or open.

## Principles the design already follows

- The FSM decides. AI output is advisory and never reaches a decision. A prompt-injection attack on the
  policy assistant can change what it says, not what anybody is granted.
- Authentication is verified on every request. The caller's API role is looked up fresh each time, never
  read from the token, so a role change or a deleted user takes effect at once.
- Tokens use an explicit algorithm allow-list and require exp, iat, sub and iss. The signing secret must be
  at least 32 characters, and the app refuses to start in production with the public development secret.
- Passwords are hashed with Argon2id. Sign-in spends the same time whether or not the user exists, fails
  with one message, and caps the length of what it will hash.
- A request that is not yours returns the same 404 as one that does not exist, so request ids are not
  revealed. Timelines and live events never include the decision log's context snapshots.
- Request bodies reject unknown fields. CORS lists explicit origins, never a wildcard, and allows no
  credentials. WebSocket connections check the browser's Origin and authenticate with the first message,
  never with a token in the URL.
- Error responses from the AI layer never include internal addresses.

## Findings fixed in this phase

| Finding | Risk | Fix |
|---|---|---|
| Sign-in had no throttling, so passwords could be guessed without limit | High | Failed sign-ins are counted per (address, user id) and per address in Redis. Five failures per user and thirty per address in 15 minutes give 429 with Retry-After, before any hashing. Successes reset the count. |
| AI-backed and submit routes were unthrottled, so one user could queue unlimited slow model calls | Medium | Per-user per-minute allowances: 20 for AI routes, 60 for access requests. |
| Policy uploads were limited only by file size, so a crafted DOCX or PDF could exhaust memory | Medium | Limits on PDF pages, DOCX parts and unpacked size (checked before parsing), paragraph count and paragraph length. |
| Request fields had no length limits and request ids no format | Low | Length caps on every free-text field and a character set for request ids. |
| No ceiling on request body size | Medium | 1 MB for ordinary requests, 11 MB for the upload route, enforced before the body is read. |
| No security headers on the API or the web app | Low | nosniff, no-frame, no-referrer and no-store on the API. A content security policy, frame, referrer and permissions headers on the web app, and X-Powered-By removed. |
| The interactive API docs were served in every environment | Low | Docs and the OpenAPI document are served only when the environment is development or test. |

If the rate-limit store (Redis) is unreachable, limiting lapses and the problem is logged, rather than
locking everyone out. That is a deliberate availability trade-off.

## Accepted risks, and why

- The login token is kept in sessionStorage, which any script running on the page can read. The content
  security policy and the absence of user-supplied HTML reduce that risk, but an httpOnly cookie would be
  safer and needs backend and CSRF work.
- Tokens last 60 minutes and cannot be revoked early. A stolen token works until it expires. A token
  version or deny-list is the usual remedy.
- The content security policy allows inline scripts, because Next.js and the theme script need them. A
  nonce-based policy would be stricter.
- Rate limits count the address the server sees. Behind a reverse proxy every client looks like the proxy
  until trusted forwarding headers are configured. Do that when deploying (Phase 8).
- Fixed rate-limit windows let a client fit up to twice the allowance across a window boundary.
- The live-update hub lives in one process, so the app must run as a single worker.
- Demo users and the demo password exist whenever the environment is development or test.

## Open items

- Dependency audit results (npm and pip) are reviewed in the next step.
- Make demo-user seeding refuse any environment that is not development or test, and refuse the
  development JWT secret outside those environments.
- Serve everything over HTTPS in deployment, with HSTS, and set the uvicorn WebSocket size limit
  (--ws-max-size) to a few kilobytes, since the default allows 16 MiB in an unauthenticated first message.