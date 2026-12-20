import fs from "node:fs";
import path from "node:path";

import { defineConfig, devices } from "@playwright/test";

// Captures the README screenshots (docs/images). Like the end-to-end tests it runs against its OWN backend,
// database and frontend, so it never touches your development data or your running dev servers:
//   backend   http://127.0.0.1:8011  (an empty SQLite file in e2e/.tmp, Redis database 3)
//   frontend  http://localhost:3100  (a production build pointed at that backend)
// Stop `npm run dev` and do not run `npm run e2e` at the same time: they share the ports and the .next folder.
// Run it with: npm run screenshots

const BACKEND_PORT = 8011;
const FRONTEND_PORT = 3100;
const TMP_DIR = path.resolve(__dirname, "e2e", ".tmp");
const DB_FILE = path.join(TMP_DIR, "governai_screenshots.db");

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
  testDir: "./screenshots",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  outputDir: "./test-results/screenshots",
  use: {
    baseURL: `http://localhost:${FRONTEND_PORT}`,
    trace: "off",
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
        REDIS_URL: "redis://localhost:6379/3",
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