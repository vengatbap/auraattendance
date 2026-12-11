import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { LeaveService } from "@/modules/leave/service/leave.service";
import { logger } from "@/lib/logger";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, invalidUuidResponse, isValidUuid, parseJsonBody } from "@/lib/api-helpers";
import { z } from "zod";

const createLeaveRequestSchema = z.object({
  employeeId: z.string().uuid(),
  leaveTypeId: z.string().uuid(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format (YYYY-MM-DD)"),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format (YYYY-MM-DD)"),
  requestedDays: z.number().positive(),
  reason: z.string().min(1),
  attachmentUrl: z.string().optional(),
});

export async function GET(req: NextRequest) {
  return logger.track("GET /api/leave/requests", async () => {
    try {
      const session = await getSession();
      const orgId = getTenantId(session);
      if (!session || !orgId) {
        return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
      }

      if (PermissionService.cannot(session, "leave.read")) {
        return createApiResponse({ success: false, message: "Forbidden", status: 403 });
      }

      const { searchParams } = new URL(req.url);
      const employeeId = searchParams.get("employeeId") || undefined;
      if (employeeId && !isValidUuid(employeeId)) {
        return invalidUuidResponse("employeeId");
      }

      const status = searchParams.get("status") || undefined;
      const startDate = searchParams.get("startDate") || undefined;
      const endDate = searchParams.get("endDate") || undefined;

      const requests = await LeaveService.listRequests(orgId, {
        employeeId,
        status,
        startDate,
        endDate,
      });

      return createApiResponse({
        success: true,
        message: "Leave requests retrieved successfully",
        data: requests,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to retrieve leave requests", "GET /api/leave/requests");
    }
  });
}

export async function POST(req: NextRequest) {
  return logger.track("POST /api/leave/requests", async () => {
    try {
      const session = await getSession();
      const orgId = getTenantId(session);
      if (!session || !orgId) {
        return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
      }

      if (
        PermissionService.cannot(session, "leave.submit") &&
        PermissionService.cannot(session, "leave.create")
      ) {
        return createApiResponse({ success: false, message: "Forbidden", status: 403 });
      }

      const bodyResult = await parseJsonBody(req);
      if (bodyResult.error) return bodyResult.error;

      const parsed = createLeaveRequestSchema.parse(bodyResult.data);

      const request = await LeaveService.submitRequest(
        orgId,
        parsed.employeeId,
        parsed.leaveTypeId,
        parsed.startDate,
        parsed.endDate,
        parsed.requestedDays,
        parsed.reason,
        parsed.attachmentUrl,
        session.userId
      );

      return createApiResponse({
        success: true,
        message: "Leave request submitted successfully",
        data: request,
        status: 201,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to submit leave request", "POST /api/leave/requests");
    }
  });
}
