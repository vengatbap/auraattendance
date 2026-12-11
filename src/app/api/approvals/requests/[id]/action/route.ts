import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, invalidUuidResponse, isValidUuid, parseJsonBody } from "@/lib/api-helpers";
import { ApprovalService } from "@/modules/approvals/approval.service";

const ActionSchema = z.object({
  action: z.enum(["approve", "reject", "delegate", "cancel"]),
  comment: z.string().max(1000).optional(),
  delegateToUserId: z.string().uuid().optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }

    const { id } = await params;
    if (!isValidUuid(id)) return invalidUuidResponse("approval request id");

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const parsed = ActionSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: parsed.error.issues,
        status: 400,
      });
    }

    if (parsed.data.action !== "cancel" && PermissionService.cannot(session, "approvals.decide")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const outcome = await ApprovalService.actOnRequest({
      organizationId: tenantId,
      requestId: id,
      actorUserId: session.userId,
      actorRole: session.role,
      ...parsed.data,
    });

    return createApiResponse({
      success: true,
      message: `Request ${parsed.data.action} processed`,
      data: outcome,
    });
  } catch (error) {
    return handleApiError(error, "Failed to act on approval request", "POST /api/approvals/requests/[id]/action");
  }
}
