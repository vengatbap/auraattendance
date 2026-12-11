import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { z } from "zod";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, parseJsonBody, handleApiError } from "@/lib/api-helpers";
import { AuditService } from "@/modules/audit/service/audit.service";
import { organizationRepository } from "@/modules/platform/organizations/repository/organization.repository";

const UpdateTenantSchema = z.object({
  status: z.enum(["active", "suspended"]).optional(),
  subscriptionPlan: z.enum(["trial", "standard", "enterprise"]).optional(),
  trialEndsAt: z.string().nullable().optional(),
});

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getSession();
    if (!session) {
      return createApiResponse({
        success: false,
        message: "Unauthorized",
        status: 401,
      });
    }

    if (PermissionService.cannot(session, "platform.organizations.update")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const { id } = await params;
    if (!isValidUuid(id)) {
      return invalidUuidResponse("tenant id");
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const result = UpdateTenantSchema.safeParse(bodyResult.data);

    if (!result.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: result.error.issues,
        status: 400,
      });
    }

    const updateData: {
      status?: "active" | "suspended";
      subscriptionPlan?: "trial" | "standard" | "enterprise";
      trialEndsAt?: Date | null;
    } = {};

    if (result.data.status) updateData.status = result.data.status;
    if (result.data.subscriptionPlan) updateData.subscriptionPlan = result.data.subscriptionPlan;
    if (result.data.trialEndsAt !== undefined) {
      updateData.trialEndsAt = result.data.trialEndsAt ? new Date(result.data.trialEndsAt) : null;
    }

    const updated = await organizationRepository.update(id, updateData);

    await AuditService.log({
      organizationId: id,
      userId: session.userId,
      action: result.data.status ? `tenant_${result.data.status}` : "tenant_plan_updated",
      entity: "organization",
      entityId: id,
      details: result.data,
    });

    return createApiResponse({
      success: true,
      message: "Tenant updated successfully",
      data: updated,
    });
  } catch (error) {
    return handleApiError(error, "Failed to update tenant", "PUT /api/admin/tenants/[id]");
  }
}
