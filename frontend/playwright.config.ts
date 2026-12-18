import fs from "node:fs";
import path from "node:path";

import { defineConfig, devices } from "@playwright/test";

// End-to-end tests run against their OWN backend, database and frontend, so they never touch
// your development data or your running dev servers:
//   backend   http://127.0.0.1:8011  (an empty SQLite file in e2e/.tmp, Redis database 1)
//   frontend  http://localhost:3100  (a production build pointed at that backend)
// Stop `npm run dev` before running them: the frontend build shares the .next folder.

const BACKEND_PORT = 8011;
const FRONTEND_PORT = 3100;
const TMP_DIR = path.resolve(__dirname, "e2e", ".tmp");
const DB_FILE = path.join(TMP_DIR, "governai_e2e.db");

// Every run starts from an empty database. Only the main process does this: the config is
// loaded again inside each test worker, by which time the backend is already using the file.
if (process.env.TEST_WORKER_INDEX === undefined) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    try {
      fs.rmSync(DB_FILE + suffix, { force: true });
    } catch {
      // A file left locked by a crashed run: this run reuses it.
    }
  }
}

const inherited = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1, // the app keeps its state in one process, so tests run one after another
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${FRONTEND_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `${process.env.E2E_PYTHON ?? "venv\\Scripts\\python.exe"} -m uvicorn api.bootstrap:build_app --factory --host 127.0.0.1 --port ${BACKEND_PORT}`,
      cwd: path.resolve(__dirname, "..", "backend"),
      url: `http://127.0.0.1:${BACKEND_PORT}/healthz`,
      timeout: 120_000,
      reuseExistingServer: false,
      stderr: "pipe",
      env: {
        ...inherited,
        DATABASE_URL: `sqlite:///${DB_FILE.replace(/\\/g, "/")}`,
        REDIS_URL: "redis://localhost:6379/1",
        CORS_ALLOWED_ORIGINS: JSON.stringify([`http://localhost:${FRONTEND_PORT}`]),
        LOG_LEVEL: "WARNING",
      },
    },
    {
      command: `npm run build && npm run start -- -p ${FRONTEND_PORT}`,
      url: `http://localhost:${FRONTEND_PORT}`,
      timeout: 240_000,
      reuseExistingServer: false,
      stderr: "pipe",
      env: { ...inherited, NEXT_PUBLIC_API_URL: `http://127.0.0.1:${BACKEND_PORT}` },
    },
  ],
});