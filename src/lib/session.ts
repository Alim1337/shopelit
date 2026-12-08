import { cookies } from "next/headers";
import { getSession, SESSION_TTL_LONG } from "./auth";
import type { SessionUser } from "@/types";

export const SESSION_COOKIE = "shop_session";

// The one place that writes the session cookie. `maxAgeSeconds` must be the
// lifetime given to createSession for the same token, so the cookie and the
// database row expire together.
export async function setSessionCookie(
  token: string,
  maxAgeSeconds: number = SESSION_TTL_LONG
): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

// ============================================================
// SERVER-SIDE SESSION HELPERS (for Server Components & API Routes)
// ============================================================

export async function getCurrentUser(): Promise<SessionUser | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE)?.value;
    if (!token) return null;
    return getSession(token);
  } catch {
    return null;
  }
}

export async function requireAuth(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error("UNAUTHORIZED");
  }
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireAuth();
  if (user.role !== "admin" && user.role !== "super_admin") {
    throw new Error("FORBIDDEN");
  }
  return user;
}

export async function requireSuperAdmin(): Promise<SessionUser> {
  const user = await requireAuth();
  if (user.role !== "super_admin") {
    throw new Error("FORBIDDEN");
  }
  return user;
}
