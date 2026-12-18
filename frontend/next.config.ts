import type { NextConfig } from "next";

// Security headers for every page (Phase 7).
//
// The content security policy blocks anything the app does not load from itself or talk to on
// purpose: other sites' scripts, framing by other sites, plugins, and requests to any server but
// the backend. Next.js and the theme script need inline scripts, so script-src allows
// 'unsafe-inline'. A nonce-based policy would be stricter and is a possible later step. The
// development server also needs eval, which production does not get.
const isProduction = process.env.NODE_ENV === "production";
const apiUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/+$/, "");
const socketUrl = apiUrl.replace(/^http/, "ws");

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  `connect-src 'self' ${apiUrl} ${socketUrl}${isProduction ? "" : " ws://localhost:* ws://127.0.0.1:*"}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The Docker image builds a self-contained server (NEXT_OUTPUT=standalone). Normal builds and tests are unaffected.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        ],
      },
    ];
  },
};

export default nextConfig;