import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { LeaveRequestRepository } from "@/modules/leave/repository/leave-request.repository";
import { logger } from "@/lib/logger";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, handleApiError } from "@/lib/api-helpers";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = await params;
  return logger.track(`GET /api/leave/requests/${resolvedParams.id}`, async () => {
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
        return invalidUuidResponse("leave request id");
      }

      const request = await LeaveRequestRepository.findById(resolvedParams.id, tenantId);
      if (!request) {
        return createApiResponse({ success: false, message: "Leave request not found", status: 404, errors: { code: "LEAVE_REQUEST_NOT_FOUND" } });
      }

      return createApiResponse({
        success: true,
        message: "Leave request retrieved successfully",
        data: request,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to retrieve leave request", `GET /api/leave/requests/${resolvedParams.id}`);
    }
  });
}
