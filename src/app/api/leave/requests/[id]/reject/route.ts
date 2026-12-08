import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { LeaveService } from "@/modules/leave/service/leave.service";
import { logger } from "@/lib/logger";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, parseJsonBody, handleApiError } from "@/lib/api-helpers";
import { z } from "zod";

const rejectLeaveRequestSchema = z.object({
  reason: z.string().min(1, "Rejection reason is required"),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = await params;
  return logger.track(`POST /api/leave/requests/${resolvedParams.id}/reject`, async () => {
    try {
      const session = await getSession();
      const tenantId = getTenantId(session);
      if (!session || !tenantId) {
        return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
      }

      if (PermissionService.cannot(session, "leave.reject")) {
        return createApiResponse({ success: false, message: "Forbidden", status: 403 });
      }

      if (!isValidUuid(resolvedParams.id)) {
        return invalidUuidResponse("leave request id");
      }

      const bodyResult = await parseJsonBody(req);
      if (bodyResult.error) return bodyResult.error;
      const parsed = rejectLeaveRequestSchema.parse(bodyResult.data);

      const request = await LeaveService.rejectRequest(tenantId, resolvedParams.id, session.userId, parsed.reason);

      return createApiResponse({
        success: true,
        message: "Leave request rejected successfully",
        data: request,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to reject leave request", `POST /api/leave/requests/${resolvedParams.id}/reject`);
    }
  });
}
