import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { PermissionService } from "@/lib/rbac";
import { AuditService } from "@/modules/audit/service/audit.service";
import { createApiResponse } from "@/lib/api-response";
import { parseJsonBody, handleApiError } from "@/lib/api-helpers";
import { authRepository } from "@/modules/auth/repository/auth.repository";

const CreateAdminSchema = z.object({
  email: z.string().email().trim().toLowerCase(),
  name: z.string().trim().min(2).max(255),
  password: z.string().min(8).max(128),
  role: z.enum(["admin", "manager", "viewer"]).default("admin"),
});

export async function GET(req: NextRequest) {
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

    if (PermissionService.cannot(session, "user.read")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const rawLimit = Number.parseInt(req.nextUrl.searchParams.get("limit") || "100", 10);
    const rawOffset = Number.parseInt(req.nextUrl.searchParams.get("offset") || "0", 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 100;
    const offset = Number.isFinite(rawOffset) ? Math.max(rawOffset, 0) : 0;

    const admins = await authRepository.listTenantAdmins(tenantId, limit, offset);

    return createApiResponse({
      success: true,
      message: "Admins fetched successfully",
      data: admins,
    });
  } catch (error) {
    return handleApiError(error, "Failed to fetch admins", "GET /api/admins");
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

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const result = CreateAdminSchema.safeParse(bodyResult.data);

    if (!result.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: result.error.issues,
        status: 400,
      });
    }

    const { email, name, password, role } = result.data;

    const existingAdmin = await authRepository.findAnyUserByEmail(email);

    if (existingAdmin) {
      return createApiResponse({
        success: false,
        message: "User already exists",
        status: 409,
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const newAdmin = await authRepository.createSafeAdminUser({
      email,
      name,
      passwordHash,
      role,
      organizationId: tenantId,
    });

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
    return handleApiError(error, "Failed to create user", "POST /api/admins");
  }
}
