import { timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { lt } from "drizzle-orm";
import { db } from "@/db";
import { sessions, passwordResetTokens, emailVerificationTokens } from "@/db/schema";
import { successResponse, errorResponse } from "@/lib/api";

// ============================================================
// DAILY CLEAN-UP OF EXPIRED SESSIONS AND TOKENS
// ============================================================
// Called once a day by Vercel Cron (see "crons" in vercel.json). Vercel sends
// "Authorization: Bearer <CRON_SECRET>" when the CRON_SECRET environment
// variable is set on the project. Without that variable this endpoint refuses
// every call, so it can never be triggered by a visitor.
//
// Deleting is safe to repeat: Vercel's cron delivery is best effort and may
// occasionally run a job twice or skip a day.
export const dynamic = "force-dynamic";

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) return errorResponse("Unauthorized", 401);

  try {
    // Compared with the app's clock, the same clock that wrote expires_at.
    const now = new Date();
    // Reset and verification links are kept one more day after they expire,
    // so "this link has expired" can still be told apart from "unknown link"
    // while someone is likely to click it.
    const tokenCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [expiredSessions, resetTokens, verificationTokens] = await Promise.all([
      db.delete(sessions).where(lt(sessions.expiresAt, now)).returning({ id: sessions.id }),
      db
        .delete(passwordResetTokens)
        .where(lt(passwordResetTokens.expiresAt, tokenCutoff))
        .returning({ id: passwordResetTokens.id }),
      db
        .delete(emailVerificationTokens)
        .where(lt(emailVerificationTokens.expiresAt, tokenCutoff))
        .returning({ id: emailVerificationTokens.id }),
    ]);

    const deleted = {
      sessions: expiredSessions.length,
      passwordResetTokens: resetTokens.length,
      emailVerificationTokens: verificationTokens.length,
    };
    console.log("[CRON purge-expired]", JSON.stringify(deleted));
    return successResponse({ deleted });
  } catch (error) {
    console.error("[CRON purge-expired ERROR]", error);
    return errorResponse("Purge failed.", 500);
  }
}
