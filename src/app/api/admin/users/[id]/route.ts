import { NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/session";
import { db } from "@/db";
import { users, auditLogs } from "@/db/schema";
import { asc, eq } from "drizzle-orm";
import {
  successResponse,
  errorResponse,
  unauthorizedResponse,
  forbiddenResponse,
  notFoundResponse,
  validationErrorResponse,
  getIpAddress,
  getUserAgent,
} from "@/lib/api";
import { generateId } from "@/lib/utils";

const updateUserSchema = z.object({
  role: z.enum(["customer", "admin", "super_admin"]).optional(),
  isActive: z.boolean().optional(),
  isBanned: z.boolean().optional(),
});

type Role = "customer" | "admin" | "super_admin";
const isAdminTier = (role: Role) => role === "admin" || role === "super_admin";

// Thrown inside the transaction to roll it back and answer with a status
class UserUpdateError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Who may change what:
//   - admin        : customers only (activate / deactivate / ban). An admin can
//                    neither touch another admin or a super_admin, nor grant
//                    an admin role.
//   - super_admin  : everyone, with two limits:
//       * nobody changes their own role or disables their own account here
//         (no accidental self-lockout, no self-demotion);
//       * the last active super_admin cannot be demoted, deactivated or banned.
// Every accepted change is written to audit_logs.
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) return unauthorizedResponse();
    if (currentUser.role !== "admin" && currentUser.role !== "super_admin") return forbiddenResponse();

    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const result = updateUserSchema.safeParse(body);
    if (!result.success) return validationErrorResponse(result.error);
    const input = result.data;

    const ipAddress = getIpAddress(req);
    const userAgent = getUserAgent(req);

    const updated = await db.transaction(async (tx) => {
      // Lock every super_admin row first, always in the same order. Two
      // requests that change super_admins at the same time then run one
      // after the other, so they cannot both pass the "last super_admin"
      // check, and they cannot deadlock.
      const superAdmins = await tx
        .select({ id: users.id, isActive: users.isActive, isBanned: users.isBanned })
        .from(users)
        .where(eq(users.role, "super_admin"))
        .orderBy(asc(users.id))
        .for("update");

      // The acting user's role is checked again under the lock: it may have
      // been changed since the session was read.
      const [actor] = await tx
        .select({ id: users.id, role: users.role, isActive: users.isActive, isBanned: users.isBanned })
        .from(users)
        .where(eq(users.id, currentUser.id))
        .limit(1);
      if (!actor || !actor.isActive || actor.isBanned || !isAdminTier(actor.role)) {
        throw new UserUpdateError("Forbidden", 403);
      }
      const actorIsSuperAdmin = actor.role === "super_admin";

      const [target] = await tx.select().from(users).where(eq(users.id, id)).limit(1).for("update");
      if (!target) throw new UserUpdateError("User not found", 404);

      // Only the fields that really change
      const changes: { role?: Role; isActive?: boolean; isBanned?: boolean } = {};
      if (input.role !== undefined && input.role !== target.role) changes.role = input.role;
      if (input.isActive !== undefined && input.isActive !== target.isActive) changes.isActive = input.isActive;
      if (input.isBanned !== undefined && input.isBanned !== target.isBanned) changes.isBanned = input.isBanned;
      if (Object.keys(changes).length === 0) return target;

      if (target.id === actor.id) {
        throw new UserUpdateError(
          "You cannot change your own role or disable your own account. Ask another super admin.",
          400
        );
      }

      // Admin-tier accounts, and the admin roles themselves, belong to super_admins
      if (!actorIsSuperAdmin) {
        if (isAdminTier(target.role)) {
          throw new UserUpdateError("Only a super admin can modify an admin or super admin account.", 403);
        }
        if (changes.role !== undefined && changes.role !== "customer") {
          throw new UserUpdateError("Only a super admin can grant an admin role.", 403);
        }
      }

      // Never leave the shop without a usable super_admin
      const next = { ...target, ...changes };
      const wasUsableSuperAdmin = target.role === "super_admin" && target.isActive && !target.isBanned;
      const staysUsableSuperAdmin = next.role === "super_admin" && next.isActive && !next.isBanned;
      if (wasUsableSuperAdmin && !staysUsableSuperAdmin) {
        const others = superAdmins.filter((u) => u.id !== target.id && u.isActive && !u.isBanned);
        if (others.length === 0) {
          throw new UserUpdateError("This is the last active super admin. Promote another super admin first.", 409);
        }
      }

      await tx.update(users).set({ ...changes, updatedAt: new Date() }).where(eq(users.id, id));

      const oldValues: Record<string, unknown> = {};
      for (const key of Object.keys(changes) as (keyof typeof changes)[]) oldValues[key] = target[key];
      await tx.insert(auditLogs).values({
        id: generateId("aud"),
        userId: actor.id,
        action: "user.update",
        entityType: "user",
        entityId: target.id,
        oldValues,
        newValues: changes,
        ipAddress,
        userAgent,
      });

      const [row] = await tx.select().from(users).where(eq(users.id, id)).limit(1);
      return row;
    });

    const { passwordHash: _passwordHash, ...safeUser } = updated;
    return successResponse(safeUser, "User updated successfully");
  } catch (error) {
    if (error instanceof UserUpdateError) {
      if (error.status === 404) return notFoundResponse("User");
      return errorResponse(error.message, error.status);
    }
    console.error("[ADMIN USER PATCH ERROR]", error);
    return errorResponse("Failed to update user.", 500);
  }
}
