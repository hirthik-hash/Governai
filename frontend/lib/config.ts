// Base URL of the GovernAI backend. NEXT_PUBLIC_ variables are inlined into the
// browser bundle at build time, so this must never hold a secret.
export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(
  /\/+$/,
  "",
);