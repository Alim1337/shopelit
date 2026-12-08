import { NextRequest } from "next/server";
import { loginSchema } from "@/lib/validations";
import {
  getUserByEmail,
  verifyPassword,
  createSession,
  updateUserLastLogin,
  SESSION_TTL_LONG,
  SESSION_TTL_SHORT,
} from "@/lib/auth";
import {
  successResponse,
  errorResponse,
  validationErrorResponse,
  rateLimit,
  getIpAddress,
} from "@/lib/api";
import { setSessionCookie } from "@/lib/session";

export async function POST(req: NextRequest) {
  try {
    const ip = getIpAddress(req);
    const { success } = rateLimit(`login:${ip}`, 10, 60000);
    if (!success) {
      return errorResponse("Too many login attempts. Please try again later.", 429);
    }

    const body = await req.json();
    const result = loginSchema.safeParse(body);

    if (!result.success) {
      return validationErrorResponse(result.error);
    }

    const { email, password, rememberMe } = result.data;

    const user = await getUserByEmail(email);

    if (!user || !user.passwordHash) {
      return errorResponse("Invalid email or password.", 401);
    }

    if (!user.isActive) {
      return errorResponse("Your account has been deactivated.", 403);
    }

    if (user.isBanned) {
      return errorResponse("Your account has been suspended.", 403);
    }

    const isValidPassword = await verifyPassword(password, user.passwordHash);
    if (!isValidPassword) {
      return errorResponse("Invalid email or password.", 401);
    }

    // One lifetime for the cookie and for the session row: 30 days with
    // "remember me", 24 hours without. (The row used to live 30 days either
    // way, so a "short" session stayed valid server-side for a month.)
    const ttlSeconds = rememberMe ? SESSION_TTL_LONG : SESSION_TTL_SHORT;

    // Create session
    const sessionToken = await createSession(
      user.id,
      ip,
      req.headers.get("user-agent") ?? undefined,
      ttlSeconds
    );

    // Update last login
    await updateUserLastLogin(user.id);

    await setSessionCookie(sessionToken, ttlSeconds);

    return successResponse({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        emailVerified: user.emailVerified,
        avatar: user.avatar,
      },
    });
  } catch (error) {
    console.error("[LOGIN ERROR]", error);
    return errorResponse("Login failed. Please try again.", 500);
  }
}
