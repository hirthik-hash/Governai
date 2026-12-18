# GovernAI - Deployment

Phase 8. How the packaged stack is built, how to run the demo, and what a real deployment still needs.

## What is in the box

deploy/docker-compose.yml starts four containers:

| Container | Image | Job |
|---|---|---|
| proxy | caddy:2-alpine | The only thing reachable from your machine, on 127.0.0.1:8080. Serves the web app at / and the API and live updates at /api. |
| frontend | built from frontend/Dockerfile | The Next.js web app, as a small self-contained server. |
| backend | built from backend/Dockerfile | The API, one uvicorn process (the app requires exactly one). |
| redis | redis:7-alpine | Locks, shared system state and rate limits. |

Neither the backend nor Redis publishes a port. Only the proxy can reach the backend, which is the only reason the
backend can trust X-Forwarded-For (--forwarded-allow-ips "*"). If you ever publish the backend's port, change that
flag to the proxy's address.

One address serves both halves because the page names /audit, /system and /policy are also API paths. The API
lives under /api, and the proxy removes the prefix before the backend sees the request.

## Run the demo

From the repository root, in Windows PowerShell, with Docker Desktop running:

    .\deploy\demo.ps1 up

The first run takes several minutes (it downloads base images and builds both images). It creates deploy\.env with
a private signing secret, starts the stack, waits until the backend reports ready, and prints the address
(http://localhost:8080). Sign in as user-007 (admin) or user-001 (regular user) with the public demo password.

Other commands: down (stop, keep data), reset (stop and delete the data), logs, status, and story (fills a fresh demo with a few example requests, see docs/demo.md).

The demo runs with APP_ENV=development, which means demo users with a public password and the interactive API docs
at /api/docs. That is why the proxy listens on 127.0.0.1 only. Never expose this stack to a network.

## Configuration

Set these in deploy\.env, or as environment variables when you run demo.ps1 (deploy/.env.example lists them):

| Variable | Meaning |
|---|---|
| JWT_SECRET_KEY | Required. Private, random, at least 32 characters. demo.ps1 generates one. |
| PORT | The port the proxy listens on, on 127.0.0.1. Default 8080. |
| PUBLIC_URL | The address people type in the browser. It is built into the web app and into the backend's allowed origins, so changing it needs: docker compose build frontend. |
| DEMO_USER_PASSWORD | The password of every demo user. |
| OLLAMA_BASE_URL, OLLAMA_MODEL | The local AI model. Ollama runs on the host, outside the containers, so the default is http://host.docker.internal:11434. Optional: only the policy features need it. |

## Data

The database and Redis data live in Docker volumes (backend_data and redis_data), so they survive restarts and
rebuilds. "demo.ps1 reset" deletes them. To back up the database, stop the stack and copy the whole /data volume,
or run SQLite's backup command inside the backend container. The database is in WAL mode, which keeps -wal and
-shm files beside it, so never copy the .db file alone (see docs/operations.md).

## Serving it over HTTPS

For a real domain, edit deploy/Caddyfile: replace ":80" with your domain name and delete the "auto_https off" block.
Publish ports 80 and 443 on the proxy container in the compose file, set PUBLIC_URL to https://your-domain, and
rebuild the web app. Caddy then obtains and renews certificates by itself and the live-update connection becomes
wss://. Add a Strict-Transport-Security header once HTTPS works.

## What a real deployment still needs

- **Users.** With APP_ENV=production the backend seeds no users, no demo password and no API docs, and refuses the
  development signing secret. That is deliberate, but it also means nobody can sign in. A real deployment needs a
  way to create the first users, resources and admin. That tool is the next step in Phase 8.
- **A production compose file** that does not use APP_ENV=development, and a secret store for JWT_SECRET_KEY.
- **A database server** if you outgrow one SQLite file (see docs/performance.md for the limits).

## Continuous integration

.github/workflows/ci.yml runs on every push and pull request: the backend tests and a dependency audit, the
frontend lint, build and dependency audit, and the Playwright browser suite against its own backend and Redis.

## Troubleshooting

- "docker compose ... failed": run ".\deploy\demo.ps1 logs" to see which container stopped.
- The web app loads but sign-in says it cannot reach the backend: PUBLIC_URL does not match the address in the
  browser. Fix it and run "docker compose build frontend" (or "demo.ps1 reset" then "up").
- The AI features say the model is unavailable: start Ollama on the host and make sure OLLAMA_MODEL is pulled.