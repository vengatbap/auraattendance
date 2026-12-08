import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { LeaveService } from "@/modules/leave/service/leave.service";
import { logger } from "@/lib/logger";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, handleApiError } from "@/lib/api-helpers";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = await params;
  return logger.track(`POST /api/leave/requests/${resolvedParams.id}/approve`, async () => {
    try {
      const session = await getSession();
      const tenantId = getTenantId(session);
      if (!session || !tenantId) {
        return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
      }

      if (PermissionService.cannot(session, "leave.approve")) {
        return createApiResponse({ success: false, message: "Forbidden", status: 403 });
      }

      if (!isValidUuid(resolvedParams.id)) {
        return invalidUuidResponse("leave request id");
      }

      const request = await LeaveService.approveRequest(tenantId, resolvedParams.id, session.userId);

      return createApiResponse({
        success: true,
        message: "Leave request approved successfully",
        data: request,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to approve leave request", `POST /api/leave/requests/${resolvedParams.id}/approve`);
    }
  });
}
