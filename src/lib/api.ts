import { isIP } from "node:net";
import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import type { ApiResponse } from "@/types";

// ============================================================
// API RESPONSE HELPERS
// ============================================================

export function successResponse<T>(
  data: T,
  message?: string,
  status: number = 200
): NextResponse<ApiResponse<T>> {
  return NextResponse.json({ success: true, data, message }, { status });
}

export function errorResponse(
  error: string,
  status: number = 400
): NextResponse<ApiResponse> {
  return NextResponse.json({ success: false, error }, { status });
}

export function unauthorizedResponse(): NextResponse<ApiResponse> {
  return errorResponse("Unauthorized", 401);
}

export function forbiddenResponse(): NextResponse<ApiResponse> {
  return errorResponse("Forbidden", 403);
}

export function notFoundResponse(resource: string = "Resource"): NextResponse<ApiResponse> {
  return errorResponse(`${resource} not found`, 404);
}

export function validationErrorResponse(
  error: ZodError
): NextResponse<ApiResponse> {
  const issues = error.issues ?? [];
  const messages = issues.map((e: { message: string }) => e.message).join(", ");
  return NextResponse.json(
    {
      success: false,
      error: "Validation failed",
      message: messages,
      details: issues,
    },
    { status: 422 }
  );
}

// ============================================================
// API ROUTE WRAPPER
// ============================================================

type RouteHandler = (
  req: NextRequest,
  context: { params: Promise<Record<string, string>> }
) => Promise<NextResponse>;

export function withErrorHandler(handler: RouteHandler): RouteHandler {
  return async (req, context) => {
    try {
      return await handler(req, context);
    } catch (error) {
      if (error instanceof ZodError) {
        return validationErrorResponse(error);
      }

      if (error instanceof Error) {
        if (error.message === "UNAUTHORIZED") return unauthorizedResponse();
        if (error.message === "FORBIDDEN") return forbiddenResponse();
        if (error.message === "NOT_FOUND") return notFoundResponse();
        console.error("[API Error]:", error.message, error.stack);
        return errorResponse(
          process.env.NODE_ENV === "development"
            ? error.message
            : "Internal server error",
          500
        );
      }

      console.error("[API Error] Unknown:", error);
      return errorResponse("Internal server error", 500);
    }
  };
}

// ============================================================
// PAGINATION HELPER
// ============================================================

export function getPagination(searchParams: URLSearchParams) {
  const page = Math.max(1, parseInt(searchParams.get("page") || "1"));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20")));
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

export function buildPaginatedResponse<T>(
  data: T[],
  total: number,
  page: number,
  limit: number
) {
  return {
    data,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    hasMore: page * limit < total,
  };
}

// ============================================================
// RATE LIMITING (in memory, per server instance)
// ============================================================
// What this limiter is: a counter kept in the memory of ONE running instance
// of the app. That is a real limit on a single long-lived server. On Vercel
// it is only a first line of defence:
//   - every serverless instance has its own Map, and Vercel runs as many
//     instances as the traffic needs, so the effective limit is
//     "maxRequests x number of warm instances", not maxRequests;
//   - an instance that is recycled or cold-started begins again at zero;
//   - nothing is shared between regions.
// It still stops a naive loop hitting one warm instance, and it costs nothing.
// It does NOT reliably stop password guessing, coupon guessing, order spam or
// email bombing. That needs a store shared by all instances (see AUDIT.md,
// roadmap 0.5).

const rateLimitMap = new Map<string, { count: number; resetTime: number }>();
const MAX_TRACKED_KEYS = 15000;
let lastSweep = 0;

// Drop expired entries so the map can't grow forever
function sweepRateLimitMap(now: number) {
  if (now - lastSweep < 60_000 && rateLimitMap.size < MAX_TRACKED_KEYS) return;
  lastSweep = now;
  for (const [key, value] of rateLimitMap) {
    if (value.resetTime < now) rateLimitMap.delete(key);
  }
  // Hard cap: evict the oldest entries (Map keeps insertion order)
  for (const key of rateLimitMap.keys()) {
    if (rateLimitMap.size <= MAX_TRACKED_KEYS) break;
    rateLimitMap.delete(key);
  }
}

export function rateLimit(
  identifier: string,
  maxRequests: number = 10,
  windowMs: number = 60000
): { success: boolean; remaining: number } {
  const now = Date.now();
  sweepRateLimitMap(now);
  const key = identifier;

  const existing = rateLimitMap.get(key);

  if (!existing || existing.resetTime < now) {
    rateLimitMap.set(key, { count: 1, resetTime: now + windowMs });
    return { success: true, remaining: maxRequests - 1 };
  }

  if (existing.count >= maxRequests) {
    return { success: false, remaining: 0 };
  }

  existing.count++;
  rateLimitMap.set(key, existing);
  return { success: true, remaining: maxRequests - existing.count };
}

// ============================================================
// REQUEST HELPERS
// ============================================================

// ------------------------------------------------------------
// Client IP
// ------------------------------------------------------------
// The IP is the key of every anonymous rate limit, so it must come from a
// value the client cannot choose. Any request header can be sent by the
// client; a header is only trustworthy when the hosting platform is known to
// overwrite it. Which one that is depends on where the app runs:
//
//   Vercel (detected through the VERCEL env var): the platform overwrites
//     x-forwarded-for with the client's public IP "to prevent IP spoofing",
//     and x-real-ip / x-vercel-forwarded-for carry the same value. Other
//     vendors' headers (cf-connecting-ip, x-nf-client-connection-ip) are NOT
//     set by Vercel: a client can put anything in them, so they are ignored.
//
//   Behind another proxy (Cloudflare, Netlify, nginx, ...): set
//     TRUSTED_IP_HEADER to the one header that proxy overwrites, for example
//     cf-connecting-ip or x-real-ip. Only do this when the app cannot be
//     reached without going through that proxy, otherwise the header is
//     client-controlled again.
//
//   Anything else: only the LAST x-forwarded-for entry is used. Every proxy
//     appends the address it saw, so the last entry was written by the proxy
//     closest to the app, while the first entries are whatever the client
//     sent. With no proxy at all, this value is still client-controlled and
//     all it is good for is a log line.
//
// Values that are not a syntactically valid IP are discarded.
function lastValidIp(value: string | null): string | null {
  if (!value) return null;
  const parts = value.split(",");
  const candidate = parts[parts.length - 1].trim();
  return candidate.length <= 45 && isIP(candidate) ? candidate : null;
}

export function getIpAddress(req: NextRequest): string {
  const h = req.headers;

  const trustedHeader = process.env.TRUSTED_IP_HEADER?.trim().toLowerCase();
  if (trustedHeader) {
    return lastValidIp(h.get(trustedHeader)) ?? "unknown";
  }

  if (process.env.VERCEL) {
    return (
      lastValidIp(h.get("x-real-ip")) ??
      lastValidIp(h.get("x-vercel-forwarded-for")) ??
      lastValidIp(h.get("x-forwarded-for")) ??
      "unknown"
    );
  }

  return lastValidIp(h.get("x-forwarded-for")) ?? "unknown";
}

export function getUserAgent(req: NextRequest): string {
  return req.headers.get("user-agent") || "unknown";
}
