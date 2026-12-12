# GovernAI frontend

The Next.js client for GovernAI, an access-governance engine where AI advises and a finite state machine decides. This app only shows and submits. It never makes a decision.

## Run it

1. Start Redis from the repo root: `docker compose up redis -d`
2. Start the backend from `backend/`: `python -m uvicorn api.bootstrap:build_app --factory --host 127.0.0.1 --port 8001`
3. In `frontend/`, create `.env.local` containing `NEXT_PUBLIC_API_URL=http://127.0.0.1:8001`
4. Run `npm install`, then `npm run dev`
5. Open http://localhost:3000. Use `localhost`, not `127.0.0.1`: the backend's CORS allow-list names that origin.

## Checks

`npm run lint` and `npm run build` must both pass before a commit.

## Layout

- `app/` holds the pages, one folder per route.
- `components/` holds shared UI.
- `lib/` holds the API client (`api.ts`), the session store, typed response shapes, and small helpers.

## Conventions

- The login token lives in `sessionStorage` and is read only through `lib/session.ts`.
- Data loading goes through `useLoad` and `useLoadWith`, which never show a stale response.
- Admin-only pages check the role themselves. The backend enforces it regardless.
- Never run `npm audit fix --force`.

## End-to-end tests

`npm run e2e` runs a browser test suite (Playwright, Chromium) against its own backend, database and frontend, so it never touches development data.

- It uses backend port 8011 with an empty SQLite file in `e2e/.tmp` and Redis database 1, and a production build of the frontend on port 3100.
- Stop `npm run dev` first: the e2e frontend build shares the `.next` folder.
- Redis must be running: `docker compose up redis -d` from the repo root.
- The first run downloads Chromium: `npx playwright install chromium`.
- After a failing run, `npm run e2e:report` opens the report, with a trace for each failed test.
- AI features are not covered, because they need a running Ollama model.
