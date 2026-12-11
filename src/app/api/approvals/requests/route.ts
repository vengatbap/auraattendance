import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, parseJsonBody } from "@/lib/api-helpers";
import { ApprovalService } from "@/modules/approvals/approval.service";

const CreateRequestSchema = z.object({
  entityType: z.enum(["LEAVE", "ATTENDANCE_ADJUSTMENT", "OVERTIME", "SHIFT_SWAP", "PROFILE_CHANGE"]),
  entityId: z.string().uuid(),
  employeeId: z.string().uuid().optional().nullable(),
  title: z.string().trim().min(2).max(255),
  summary: z.string().max(1000).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "approvals.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const status = req.nextUrl.searchParams.get("status") || undefined;
    const requests = await ApprovalService.listRequests(tenantId, status);
    return createApiResponse({ success: true, message: "Approval requests fetched", data: requests });
  } catch (error) {
    return handleApiError(error, "Failed to fetch approval requests", "GET /api/approvals/requests");
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "approvals.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const parsed = CreateRequestSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: parsed.error.issues,
        status: 400,
      });
    }

    const created = await ApprovalService.createRequest({
      organizationId: tenantId,
      requesterUserId: session.userId,
      ...parsed.data,
    });

    return createApiResponse({
      success: true,
      message: "Approval workflow initiated",
      data: created,
      status: 201,
    });
  } catch (error) {
    return handleApiError(error, "Failed to initiate approval request", "POST /api/approvals/requests");
  }
}
