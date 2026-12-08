import { NextRequest, NextResponse } from "next/server";

// ============================================================
// CONTENT SECURITY POLICY FOR PAGES
// ============================================================
// Runs before every page render. It creates a one-time nonce, puts the policy
// on the request (Next.js reads the nonce from it and adds it to its own
// scripts) and on the response (the browser enforces it).
//
// script-src has no 'unsafe-inline': an injected <script>, an inline event
// handler (onerror=...) or a javascript: URL does not run, even if one ever
// got past the HTML sanitiser.
//
// The other security headers (HSTS, nosniff, ...) and the policy for /api
// are static and live in next.config.ts.
//
// Trade-off to know about: a nonce only exists while a request is being
// rendered, so pages protected this way cannot be statically generated or
// served from ISR. Every page of this app is rendered per request today. If
// pages are made static later (AUDIT.md, roadmap 3.1), this policy has to
// change for those pages (hash-based CSP, or no nonce).
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";

  const csp = [
    "default-src 'self'",
    // 'strict-dynamic': scripts loaded by an already trusted script are allowed.
    // 'unsafe-eval' is needed by React's dev tooling only, never in production.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Inline style attributes are used by the UI (animations, toasts)
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    // Product and brand images come from several hosts; images cannot run code
    "img-src 'self' data: blob: https:",
    "media-src 'self' https:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  // Next.js takes the nonce from the *request* header of this name
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });

  // CSP_REPORT_ONLY=1 makes the browser report violations in its console
  // without blocking anything: a way to try a policy change safely.
  response.headers.set(
    process.env.CSP_REPORT_ONLY === "1"
      ? "Content-Security-Policy-Report-Only"
      : "Content-Security-Policy",
    csp
  );
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only. API routes get a static policy from next.config.ts, and
      // static files and optimized images need none.
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      // Link prefetches are not documents: skip them
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
