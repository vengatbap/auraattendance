import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { LeavePolicyService } from "@/modules/leave/service/leave-policy.service";
import { logger } from "@/lib/logger";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, parseJsonBody, handleApiError } from "@/lib/api-helpers";
import { z } from "zod";

const updateLeaveTypeSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  isPaid: z.boolean().optional(),
  annualAllowance: z.number().min(0).optional(),
  carryForwardAllowed: z.boolean().optional(),
  maxCarryForward: z.number().min(0).optional(),
  requiresApproval: z.boolean().optional(),
  requiresAttachment: z.boolean().optional(),
  status: z.string().max(50).optional(),
});

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = await params;
  return logger.track(`GET /api/leave/types/${resolvedParams.id}`, async () => {
    try {
      const session = await getSession();
      const tenantId = getTenantId(session);
      if (!session || !tenantId) {
        return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
      }

      if (PermissionService.cannot(session, "leave.read")) {
        return createApiResponse({ success: false, message: "Forbidden", status: 403 });
      }

      if (!isValidUuid(resolvedParams.id)) {
        return invalidUuidResponse("leave type id");
      }

      const type = await LeavePolicyService.getType(resolvedParams.id, tenantId);
      if (!type) {
        return createApiResponse({ success: false, message: "Leave type not found", status: 404, errors: { code: "LEAVE_TYPE_NOT_FOUND" } });
      }

      return createApiResponse({
        success: true,
        message: "Leave type retrieved successfully",
        data: type,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to retrieve leave type", `GET /api/leave/types/${resolvedParams.id}`);
    }
  });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = await params;
  return logger.track(`PATCH /api/leave/types/${resolvedParams.id}`, async () => {
    try {
      const session = await getSession();
      const tenantId = getTenantId(session);
      if (!session || !tenantId) {
        return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
      }

      if (PermissionService.cannot(session, "leave.manage_types")) {
        return createApiResponse({ success: false, message: "Forbidden", status: 403 });
      }

      if (!isValidUuid(resolvedParams.id)) {
        return invalidUuidResponse("leave type id");
      }

      const bodyResult = await parseJsonBody(req);
      if (bodyResult.error) return bodyResult.error;
      const parsed = updateLeaveTypeSchema.parse(bodyResult.data);

      const updatedType = await LeavePolicyService.updateType(resolvedParams.id, tenantId, {
        ...parsed,
        updatedBy: session.userId,
      });

      if (!updatedType) {
        return createApiResponse({ success: false, message: "Leave type not found", status: 404, errors: { code: "LEAVE_TYPE_NOT_FOUND" } });
      }

      return createApiResponse({
        success: true,
        message: "Leave type updated successfully",
        data: updatedType,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to update leave type", `PATCH /api/leave/types/${resolvedParams.id}`);
    }
  });
}
