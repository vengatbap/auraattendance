import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, parseJsonBody, handleApiError } from "@/lib/api-helpers";
import { AuditService } from "@/modules/audit/service/audit.service";
import { organizationRepository } from "@/modules/platform/organizations/repository/organization.repository";

const UpdateFeatureFlagsSchema = z.object({
  organizationId: z.string().uuid(),
  featureFlags: z.record(z.string().min(1).max(64), z.boolean()),
});

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return createApiResponse({
        success: false,
        message: "Unauthorized",
        status: 401,
      });
    }

    if (PermissionService.cannot(session, "platform.organizations.read")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const { searchParams } = new URL(req.url);
    const orgId = searchParams.get("organizationId");

    if (!orgId) {
      return createApiResponse({
        success: false,
        message: "Organization ID is required",
        status: 400,
      });
    }
    if (!isValidUuid(orgId)) {
      return invalidUuidResponse("organizationId");
    }

    const org = await organizationRepository.findById(orgId);

    if (!org) {
      return createApiResponse({
        success: false,
        message: "Organization not found",
        status: 404,
      });
    }

    return createApiResponse({
      success: true,
      message: "Feature flags fetched successfully",
      data: { featureFlags: org.featureFlags },
    });
  } catch (error) {
    return handleApiError(error, "Failed to fetch feature flags", "GET /api/admin/features");
  }
}

export async function PUT(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return createApiResponse({
        success: false,
        message: "Unauthorized",
        status: 401,
      });
    }

    if (PermissionService.cannot(session, "platform.features.update")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const parsed = UpdateFeatureFlagsSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: parsed.error.issues,
        status: 400,
      });
    }

    const { organizationId, featureFlags } = parsed.data;

    const updated = await organizationRepository.update(organizationId, { featureFlags });

    await AuditService.log({
      organizationId,
      userId: session.userId,
      action: "update_features",
      entity: "organization",
      entityId: organizationId,
      details: { featureFlags },
    });

    return createApiResponse({
      success: true,
      message: "Feature flags updated successfully",
      data: { featureFlags: updated.featureFlags },
    });
  } catch (error) {
    return handleApiError(error, "Failed to update feature flags", "PUT /api/admin/features");
  }
}
