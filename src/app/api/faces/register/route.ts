import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { AuditService } from "@/modules/audit/service/audit.service";
import { createApiResponse } from "@/lib/api-response";
import {
  isValidUuid,
  invalidUuidResponse,
  parseJsonBody,
  handleApiError,
} from "@/lib/api-helpers";
import { faceProfileRepository } from "@/modules/attendance-engine/repository/face-profile.repository";
import { computeEuclideanDistance } from "@/modules/attendance-engine/stages/authentication-stage";

const RegisterFaceSchema = z.object({
  employeeId: z.string().uuid("Invalid employee ID"),
  descriptor: z
    .array(z.number().finite("Descriptor must contain finite numbers"))
    .length(128, "Face descriptor must contain exactly 128 dimensions"),
});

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

    if (PermissionService.cannot(session, "employee.update")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;

    const parsed = RegisterFaceSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: parsed.error.issues,
        status: 400,
      });
    }

    const { employeeId, descriptor } = parsed.data;

    const employee = await faceProfileRepository.findEmployeeInOrg(employeeId, tenantId);
    if (!employee) {
      return createApiResponse({
        success: false,
        message: "Employee not found in this organization",
        status: 404,
      });
    }

    // Duplicate employee face identity detection across active org profiles
    const otherProfiles = await faceProfileRepository.findOtherActiveEmbeddings(
      tenantId,
      employeeId
    );
    for (const profile of otherProfiles) {
      const dist = computeEuclideanDistance(descriptor, profile.embedding);
      if (dist < 0.45) {
        return createApiResponse({
          success: false,
          message:
            "This face matches another enrolled employee in your organization. Duplicate biometric identity is not permitted.",
          errors: { code: "DUPLICATE_BIOMETRIC_IDENTITY" },
          status: 409,
        });
      }
    }

    // Store AES-256-GCM encrypted embedding; never echo raw embedding back in API response
    const safeProfile = await faceProfileRepository.upsertEncryptedProfile(
      tenantId,
      employeeId,
      descriptor
    );

    await AuditService.log({
      organizationId: tenantId,
      userId: session.userId,
      action: "FACE_REGISTERED",
      entity: "face_profiles",
      entityId: safeProfile.id,
      details: {
        employeeId,
        employeeCode: employee.employeeCode,
        version: safeProfile.version,
        modelVersion: safeProfile.modelVersion,
        encrypted: true,
      },
    });

    return createApiResponse({
      success: true,
      message: "Biometric face profile enrolled and encrypted successfully",
      data: safeProfile,
      status: 201,
    });
  } catch (error) {
    return handleApiError(error, "Failed to register face profile", "POST /api/faces/register");
  }
}

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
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
        message: "employeeId query parameter is required",
        status: 400,
      });
    }
    if (!isValidUuid(employeeId)) {
      return invalidUuidResponse("employeeId");
    }

    const profile = await faceProfileRepository.findSafeProfileStatus(tenantId, employeeId);
    return createApiResponse({
      success: true,
      message: profile ? "Face profile status retrieved" : "No active face profile enrolled",
      data: {
        enrolled: Boolean(profile),
        profile,
      },
    });
  } catch (error) {
    return handleApiError(error, "Failed to load face profile status", "GET /api/faces/register");
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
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
        message: "employeeId query parameter is required",
        status: 400,
      });
    }
    if (!isValidUuid(employeeId)) {
      return invalidUuidResponse("employeeId");
    }

    const revoked = await faceProfileRepository.revokeProfiles(tenantId, employeeId);

    await AuditService.log({
      organizationId: tenantId,
      userId: session.userId,
      action: "FACE_REVOKED",
      entity: "face_profiles",
      entityId: employeeId,
      details: { revokedCount: revoked.length },
    });

    return createApiResponse({
      success: true,
      message: "Biometric face profile revoked successfully",
      data: { revokedCount: revoked.length },
    });
  } catch (error) {
    return handleApiError(error, "Failed to revoke face profile", "DELETE /api/faces/register");
  }
}
