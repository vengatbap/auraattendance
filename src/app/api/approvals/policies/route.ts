import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, parseJsonBody } from "@/lib/api-helpers";
import { ApprovalService } from "@/modules/approvals/approval.service";

const PolicySchema = z.object({
  entityType: z.enum(["LEAVE", "ATTENDANCE_ADJUSTMENT", "OVERTIME", "SHIFT_SWAP", "PROFILE_CHANGE"]),
  name: z.string().trim().min(2).max(255),
  levels: z
    .array(
      z.object({
        level: z.number().int().min(1).max(5),
        label: z.string().trim().min(1).max(120),
        approverRole: z.enum(["manager", "admin", "super_admin"]),
        escalateAfterHours: z.number().int().min(1).max(720).optional(),
      })
    )
    .min(1)
    .max(5),
});

export async function GET() {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "approvals.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const policies = await ApprovalService.listPolicies(tenantId);
    return createApiResponse({ success: true, message: "Approval policies fetched", data: policies });
  } catch (error) {
    return handleApiError(error, "Failed to fetch approval policies", "GET /api/approvals/policies");
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "approvals.manage")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const parsed = PolicySchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: parsed.error.issues,
        status: 400,
      });
    }

    const saved = await ApprovalService.upsertPolicy({
      organizationId: tenantId,
      userId: session.userId,
      ...parsed.data,
    });

    return createApiResponse({
      success: true,
      message: "Approval policy saved",
      data: saved,
      status: 201,
    });
  } catch (error) {
    return handleApiError(error, "Failed to save approval policy", "POST /api/approvals/policies");
  }
}
