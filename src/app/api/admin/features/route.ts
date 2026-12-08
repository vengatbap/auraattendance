import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, parseJsonBody, handleApiError } from "@/lib/api-helpers";
import { AuditService } from "@/modules/audit/service/audit.service";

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

    // RBAC Authorization check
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

    const [org] = await db
      .select({ featureFlags: organizations.featureFlags })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1);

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

    // RBAC Authorization check
    if (PermissionService.cannot(session, "platform.features.update")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const bodyResult = await parseJsonBody<{ organizationId?: string; featureFlags?: Record<string, boolean> }>(req);
    if (bodyResult.error) return bodyResult.error;
    const { organizationId, featureFlags } = bodyResult.data;

    if (!organizationId || !featureFlags) {
      return createApiResponse({
        success: false,
        message: "Organization ID and feature flags are required",
        status: 400,
      });
    }
    if (!isValidUuid(organizationId)) {
      return invalidUuidResponse("organizationId");
    }

    // Fetch original tenant to support optimistic locking
    const [originalOrg] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    if (!originalOrg) {
      return createApiResponse({
        success: false,
        message: "Organization not found",
        status: 404,
      });
    }

    const currentVersion = originalOrg.version ?? 1;

    const [updated] = await db
      .update(organizations)
      .set({
        featureFlags,
        updatedAt: new Date(),
        version: currentVersion + 1,
      })
      .where(
        and(
          eq(organizations.id, organizationId),
          eq(organizations.version, currentVersion)
        )
      )
      .returning();

    if (!updated) {
      return createApiResponse({
        success: false,
        message: "Concurrent update detected. The organization features have been modified by another process. Please reload and try again.",
        errors: { code: "CONCURRENCY_CONFLICT" },
        status: 409,
      });
    }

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
