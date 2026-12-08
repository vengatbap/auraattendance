import { NextRequest } from "next/server";
import { db } from "@/db";
import { faceProfiles, employees } from "@/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { AuditService } from "@/modules/audit/service/audit.service";
import { logger } from "@/lib/logger";
import { PermissionService } from "@/lib/rbac";
import { isAllowed } from "@/lib/rate-limit";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, handleApiError } from "@/lib/api-helpers";
import { FeatureService, FeatureRegistry } from "@/lib/features";

const RegisterFaceSchema = z.object({
  employeeId: z.string().uuid(),
  descriptor: z.array(z.number()),
  images: z.array(z.string()).optional(),
});

function getEuclideanDistance(arr1: number[], arr2: number[]): number {
  if (arr1.length !== arr2.length) return 1.0;
  let sum = 0;
  for (let i = 0; i < arr1.length; i++) {
    const diff = arr1[i] - arr2[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

export async function POST(req: NextRequest) {
  return logger.track("POST /api/faces/register", async () => {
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

      // RBAC Authorization check
      if (PermissionService.cannot(session, "employee.update")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      // Verify feature flag
      const isFeatureEnabled = await FeatureService.isEnabled(tenantId, FeatureRegistry.FACE);
      if (!isFeatureEnabled) {
        return createApiResponse({
          success: false,
          message: "Forbidden: face biometrics feature is disabled for this organization",
          status: 403,
        });
      }

      const body = await req.json();
      const result = RegisterFaceSchema.safeParse(body);

      if (!result.success) {
        return createApiResponse({
          success: false,
          message: "Invalid payload",
          errors: result.error.format(),
          status: 400,
        });
      }

      const { employeeId, descriptor } = result.data;

      // Rate limit: 3 requests/5 minutes/employee
      if (!isAllowed(`register_face:${employeeId}`, 3, 5 * 60 * 1000)) {
        return createApiResponse({
          success: false,
          message: "Too many face enrollment requests. Please try again in 5 minutes.",
          status: 429,
        });
      }

      // Verify employee exists and belongs to the same organization
      const [employee] = await db
        .select()
        .from(employees)
        .where(
          and(
            eq(employees.id, employeeId),
            eq(employees.organizationId, tenantId),
            isNull(employees.deletedAt)
          )
        )
        .limit(1);

      if (!employee) {
        return createApiResponse({
          success: false,
          message: "Employee not found",
          status: 404,
        });
      }

      // Perform duplicate face vector checks in the tenant
      const otherProfiles = await db
        .select()
        .from(faceProfiles)
        .where(eq(faceProfiles.organizationId, tenantId));

      for (const profile of otherProfiles) {
        if (profile.employeeId === employeeId) continue;
        const dist = getEuclideanDistance(descriptor, profile.embedding as number[]);
        if (dist < 0.45) {
          return createApiResponse({
            success: false,
            message: "Duplicate face profile detected. This biometric pattern matches another registered employee.",
            status: 409,
          });
        }
      }

      // Delete existing face profile for this employee (only one active face per employee)
      await db
        .delete(faceProfiles)
        .where(
          and(
            eq(faceProfiles.employeeId, employeeId),
            eq(faceProfiles.organizationId, tenantId)
          )
        );

      // Create new face profile
      const [newProfile] = await db
        .insert(faceProfiles)
        .values({
          organizationId: tenantId,
          employeeId,
          embedding: descriptor,
          isActive: true,
          version: 1,
        })
        .returning();

      // Audit Log
      await AuditService.log({
        organizationId: tenantId,
        userId: session.userId,
        action: "register_biometrics",
        entity: "employee",
        entityId: employeeId,
        details: { employeeCode: employee.employeeCode, name: employee.name },
      });

      return createApiResponse({
        success: true,
        message: "Face registered successfully",
        data: newProfile,
        status: 201,
      });
    } catch (err: unknown) {
      const error = err as Error;
      logger.error("Error registering face profile", error);
      return createApiResponse({
        success: false,
        message: error.message || "Failed to register face",
        status: 500,
      });
    }
  });
}

export async function GET(req: NextRequest) {
  return logger.track("GET /api/faces/register", async () => {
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

      if (PermissionService.cannot(session, "employee.read")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      const employeeId = req.nextUrl.searchParams.get("employeeId");
      if (!employeeId) {
        return createApiResponse({
          success: false,
          message: "employeeId is required",
          status: 400,
        });
      }
      if (!isValidUuid(employeeId)) {
        return invalidUuidResponse("employeeId");
      }

      const [profile] = await db
        .select()
        .from(faceProfiles)
        .where(
          and(
            eq(faceProfiles.employeeId, employeeId),
            eq(faceProfiles.organizationId, tenantId)
          )
        )
        .limit(1);

      if (!profile) {
        return createApiResponse({
          success: false,
          message: "Face profile not found",
          status: 404,
        });
      }

      return createApiResponse({
        success: true,
        message: "Face profile retrieved",
        data: profile,
      });
    } catch (error) {
      return handleApiError(error, "Failed to fetch face profile", "GET /api/faces/register");
    }
  });
}

export async function DELETE(req: NextRequest) {
  return logger.track("DELETE /api/faces/register", async () => {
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

      if (PermissionService.cannot(session, "employee.update")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      const employeeId = req.nextUrl.searchParams.get("employeeId");
      if (!employeeId) {
        return createApiResponse({
          success: false,
          message: "employeeId is required",
          status: 400,
        });
      }
      if (!isValidUuid(employeeId)) {
        return invalidUuidResponse("employeeId");
      }

      await db
        .delete(faceProfiles)
        .where(
          and(
            eq(faceProfiles.employeeId, employeeId),
            eq(faceProfiles.organizationId, tenantId)
          )
        );

      // Audit Log
      await AuditService.log({
        organizationId: tenantId,
        userId: session.userId,
        action: "delete_biometrics",
        entity: "employee",
        entityId: employeeId,
      });

      return createApiResponse({
        success: true,
        message: "Face profile deleted successfully",
      });
    } catch (error) {
      return handleApiError(error, "Failed to delete face profile", "DELETE /api/faces/register");
    }
  });
}
