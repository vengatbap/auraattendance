import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { LeavePolicyService } from "@/modules/leave/service/leave-policy.service";
import { logger } from "@/lib/logger";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, parseJsonBody } from "@/lib/api-helpers";
import { z } from "zod";

const createLeaveTypeSchema = z.object({
  code: z.string().min(1).max(50),
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  isPaid: z.boolean().default(true),
  annualAllowance: z.number().min(0).default(0),
  carryForwardAllowed: z.boolean().default(false),
  maxCarryForward: z.number().min(0).default(0),
  requiresApproval: z.boolean().default(true),
  requiresAttachment: z.boolean().default(false),
});

export async function GET() {
  return logger.track("GET /api/leave/types", async () => {
    try {
      const session = await getSession();
      const tenantId = getTenantId(session);
      if (!session || !tenantId) {
        return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
      }

      if (PermissionService.cannot(session, "leave.read")) {
        return createApiResponse({ success: false, message: "Forbidden", status: 403 });
      }

      const types = await LeavePolicyService.listTypes(tenantId);

      return createApiResponse({
        success: true,
        message: "Leave types retrieved successfully",
        data: types,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to retrieve leave types", "GET /api/leave/types");
    }
  });
}

export async function POST(req: NextRequest) {
  return logger.track("POST /api/leave/types", async () => {
    try {
      const session = await getSession();
      const tenantId = getTenantId(session);
      if (!session || !tenantId) {
        return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
      }

      if (PermissionService.cannot(session, "leave.manage_types")) {
        return createApiResponse({ success: false, message: "Forbidden", status: 403 });
      }

      const bodyResult = await parseJsonBody(req);
      if (bodyResult.error) return bodyResult.error;
      const parsed = createLeaveTypeSchema.parse(bodyResult.data);

      const newType = await LeavePolicyService.createType({
        ...parsed,
        organizationId: tenantId,
        createdBy: session.userId,
      });

      return createApiResponse({
        success: true,
        message: "Leave type created successfully",
        data: newType,
        status: 201,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to create leave type", "POST /api/leave/types");
    }
  });
}
