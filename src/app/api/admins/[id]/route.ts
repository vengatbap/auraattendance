import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { db } from "@/db";
import { users } from "@/db/schema";
import bcrypt from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { PermissionService } from "@/lib/rbac";
import { AuditService } from "@/modules/audit/service/audit.service";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, parseJsonBody, handleApiError } from "@/lib/api-helpers";

const UpdateAdminSchema = z.object({
  name: z.string().min(2).optional(),
  password: z.string().min(8).optional(),
  role: z.enum(["admin", "manager", "viewer"]).optional(),
});

const safeUserColumns = {
  id: users.id,
  organizationId: users.organizationId,
  email: users.email,
  name: users.name,
  role: users.role,
  isPlatformUser: users.isPlatformUser,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
  version: users.version,
};

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || (!tenantId && !session.isPlatformUser)) {
      return createApiResponse({
        success: false,
        message: "Unauthorized",
        status: 401,
      });
    }

    if (PermissionService.cannot(session, "user.read")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const { id } = await params;
    if (!isValidUuid(id)) {
      return invalidUuidResponse("admin id");
    }
    const [targetUser] = await db.select(safeUserColumns).from(users).where(eq(users.id, id)).limit(1);
    if (!targetUser) {
      return createApiResponse({
        success: false,
        message: "User not found",
        status: 404,
      });
    }

    if (!session.isPlatformUser && targetUser.organizationId !== tenantId) {
      return createApiResponse({
        success: false,
        message: "Forbidden: Cross-tenant access denied",
        status: 403,
      });
    }

    return createApiResponse({
      success: true,
      message: "User fetched successfully",
      data: targetUser,
    });
  } catch (error) {
    return handleApiError(error, "Failed to fetch user", "GET /api/admins/[id]");
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || (!tenantId && !session.isPlatformUser)) {
      return createApiResponse({
        success: false,
        message: "Unauthorized",
        status: 401,
      });
    }

    if (PermissionService.cannot(session, "user.update")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const { id } = await params;
    if (!isValidUuid(id)) {
      return invalidUuidResponse("admin id");
    }
    const [targetUser] = await db.select(safeUserColumns).from(users).where(eq(users.id, id)).limit(1);

    if (!targetUser) {
      return createApiResponse({
        success: false,
        message: "User not found",
        status: 404,
      });
    }

    if (!session.isPlatformUser && targetUser.organizationId !== tenantId) {
      return createApiResponse({
        success: false,
        message: "Forbidden: Cross-tenant access denied",
        status: 403,
      });
    }

    if (targetUser.isPlatformUser && !session.isPlatformUser) {
      return createApiResponse({
        success: false,
        message: "Forbidden: Cannot modify platform operator",
        status: 403,
      });
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const result = UpdateAdminSchema.safeParse(bodyResult.data);

    if (!result.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: result.error.issues,
        status: 400,
      });
    }

    const { name, password, role } = result.data;
    const currentVersion = targetUser.version ?? 1;

    const updateData: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
      version: currentVersion + 1,
    };

    if (name) updateData.name = name;
    if (role) updateData.role = role;
    if (password) {
      updateData.passwordHash = await bcrypt.hash(password, 12);
    }

    const [updated] = await db
      .update(users)
      .set(updateData)
      .where(and(eq(users.id, id), eq(users.version, currentVersion)))
      .returning(safeUserColumns);

    if (!updated) {
      return createApiResponse({
        success: false,
        message: "Concurrent update detected. User record has been modified by another process. Please reload and try again.",
        status: 409,
      });
    }

    await AuditService.log({
      organizationId: targetUser.organizationId ?? tenantId,
      userId: session.userId,
      action: "ADMIN_UPDATED",
      entity: "users",
      entityId: updated.id,
      details: { updatedFields: Object.keys(result.data).filter((k) => k !== "password") },
    });

    return createApiResponse({
      success: true,
      message: "User updated successfully",
      data: updated,
    });
  } catch (error) {
    return handleApiError(error, "Failed to update user", "PUT /api/admins/[id]");
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || (!tenantId && !session.isPlatformUser)) {
      return createApiResponse({
        success: false,
        message: "Unauthorized",
        status: 401,
      });
    }

    if (PermissionService.cannot(session, "user.archive")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const { id } = await params;
    if (!isValidUuid(id)) {
      return invalidUuidResponse("admin id");
    }
    const [targetUser] = await db.select(safeUserColumns).from(users).where(eq(users.id, id)).limit(1);

    if (!targetUser) {
      return createApiResponse({
        success: false,
        message: "User not found",
        status: 404,
      });
    }

    if (!session.isPlatformUser && targetUser.organizationId !== tenantId) {
      return createApiResponse({
        success: false,
        message: "Forbidden: Cross-tenant access denied",
        status: 403,
      });
    }

    if (targetUser.isPlatformUser) {
      return createApiResponse({
        success: false,
        message: "Forbidden: Cannot delete platform operator",
        status: 403,
      });
    }

    await db
      .update(users)
      .set({
        deletedAt: new Date(),
        updatedAt: new Date(),
        version: (targetUser.version ?? 1) + 1,
      })
      .where(eq(users.id, id));

    await AuditService.log({
      organizationId: targetUser.organizationId ?? tenantId,
      userId: session.userId,
      action: "ADMIN_ARCHIVED",
      entity: "users",
      entityId: targetUser.id,
      details: { email: targetUser.email },
    });

    return createApiResponse({
      success: true,
      message: "User deleted successfully",
    });
  } catch (error) {
    return handleApiError(error, "Failed to delete user", "DELETE /api/admins/[id]");
  }
}
