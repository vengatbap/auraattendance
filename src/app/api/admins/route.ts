import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { db } from "@/db";
import { users } from "@/db/schema";
import bcrypt from "bcryptjs";
import { and, eq, ne, isNull, type SQL } from "drizzle-orm";
import { z } from "zod";
import { PermissionService } from "@/lib/rbac";
import { AuditService } from "@/modules/audit/service/audit.service";
import { createApiResponse } from "@/lib/api-response";

const CreateAdminSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2),
  password: z.string().min(8),
  role: z.enum(["admin", "manager", "viewer"]).default("admin"),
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

export async function GET() {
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

    const conditions: SQL[] = [isNull(users.deletedAt)];
    if (tenantId) {
      conditions.push(eq(users.organizationId, tenantId));
      conditions.push(ne(users.isPlatformUser, true));
    }

    const admins = await db
      .select(safeUserColumns)
      .from(users)
      .where(and(...conditions));

    return createApiResponse({
      success: true,
      message: "Admins fetched successfully",
      data: admins,
    });
  } catch (error) {
    console.error("Failed to fetch admins:", error);
    return createApiResponse({
      success: false,
      message: "Failed to fetch admins",
      status: 500,
    });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({
        success: false,
        message: "Unauthorized",
        status: 401,
      });
    }

    if (PermissionService.cannot(session, "user.invite")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const body = await req.json();
    const result = CreateAdminSchema.safeParse(body);

    if (!result.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: result.error.issues,
        status: 400,
      });
    }

    const { email, name, password, role } = result.data;

    const [existingAdmin] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existingAdmin) {
      return createApiResponse({
        success: false,
        message: "User already exists",
        status: 409,
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const [newAdmin] = await db
      .insert(users)
      .values({
        email,
        name,
        passwordHash,
        role,
        organizationId: tenantId,
        isPlatformUser: false,
        version: 1,
      })
      .returning(safeUserColumns);

    await AuditService.log({
      organizationId: tenantId,
      userId: session.userId,
      action: "ADMIN_CREATED",
      entity: "users",
      entityId: newAdmin.id,
      details: { email: newAdmin.email, role: newAdmin.role },
    });

    return createApiResponse({
      success: true,
      message: "Admin created successfully",
      data: newAdmin,
      status: 201,
    });
  } catch (error) {
    console.error("Error creating user:", error);
    return createApiResponse({
      success: false,
      message: "Failed to create user",
      status: 500,
    });
  }
}
