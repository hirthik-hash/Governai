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
  way to create the first users, resources and admin. That tool is manage.py: see Production below.
- **A production compose file**: see Production below. Keep JWT_SECRET_KEY in a secret store rather than in a file on the server if you can.
- **A database server** if you outgrow one SQLite file (see docs/performance.md for the limits).

## Continuous integration

.github/workflows/ci.yml runs on every push and pull request: the backend tests and a dependency audit, the
frontend lint, build and dependency audit, and the Playwright browser suite against its own backend and Redis.

## Troubleshooting

- "docker compose ... failed": run ".\deploy\demo.ps1 logs" to see which container stopped.
- The web app loads but sign-in says it cannot reach the backend: PUBLIC_URL does not match the address in the
  browser. Fix it and run "docker compose build frontend" (or "demo.ps1 reset" then "up").
- The AI features say the model is unavailable: start Ollama on the host and make sure OLLAMA_MODEL is pulled.

## Production

The production stack is the demo stack plus docker-compose.production.yml. The differences: the backend runs with
APP_ENV=production, so it has no demo users, no demo password and no API docs; Caddy serves your own domain over
HTTPS, with a certificate it obtains and renews by itself; and you create the people yourself.

### 1. Settings

Create deploy/.env (git ignores it) with at least:

    JWT_SECRET_KEY=<a private random value of at least 32 characters>
    DOMAIN=governai.example.com
    PUBLIC_URL=https://governai.example.com

DOMAIN must point at this machine, and ports 80 and 443 must be reachable from the internet, so Caddy can obtain its
certificate. To generate a secret in PowerShell:

    [Convert]::ToBase64String((1..36 | ForEach-Object { Get-Random -Maximum 256 }) -as [byte[]]).Replace("+","-").Replace("/","_")

PUBLIC_URL is built into the web app, so after changing it run: docker compose build frontend.

### 2. Start it

    cd deploy
    docker compose -f docker-compose.yml -f docker-compose.production.yml up -d --build

### 3. Create the people

Describe your organisation in a JSON file. deploy/org.example.json is a template: people with their department,
clearance (0 to 5), approver (reports_to) and whether they are an administrator, and the resources with their
sensitivity (public, internal, restricted or top_secret). Then, from the deploy folder in PowerShell:

    Get-Content .\org.json -Raw | docker compose -f docker-compose.yml -f docker-compose.production.yml exec -T backend python manage.py provision - --generate-passwords

The command checks the whole file first and reports every problem. It adds the people and resources that are new,
leaves anyone who already exists exactly as they are, and prints a generated password for each new person once.
Pass the passwords on to their owners and do not keep the output.

If you only want a first administrator, run (it asks for a password):

    docker compose -f docker-compose.yml -f docker-compose.production.yml exec backend python manage.py init-admin --id root --name "Root Admin" --department security --role Administrator

The other commands are set-password USER_ID, set-role USER_ID admin|user and list-users.

### What is not there yet

- There is no self-service password reset; people can change their own password on the Settings page. An administrator sets passwords with manage.py set-password.
- manage.py adds people and resources but does not edit or remove them. Someone already in the database is left
  unchanged by a file.
- One SQLite file in a Docker volume is the database. See docs/performance.md for what that handles, and
  docs/operations.md for backups.

## Checking a release

.\deploy\smoke-production.ps1 starts a throwaway production-mode stack on https://localhost:18443 (Caddy makes its
own certificate for localhost), runs 15 checks through it, and removes it again. It covers HTTPS and HSTS, the
absence of demo users and API docs, provisioning, sign-in, an administrator, a granted request, an escalation and its
approval. It uses its own project name, ports and secret, so it does not touch a stack you are running. It needs
Docker Desktop, and its exit code is the number of failed checks.