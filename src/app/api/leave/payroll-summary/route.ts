import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { LeaveService } from "@/modules/leave/service/leave.service";
import { logger } from "@/lib/logger";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, invalidUuidResponse, isValidUuid } from "@/lib/api-helpers";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest) {
  return logger.track("GET /api/leave/payroll-summary", async () => {
    try {
      const session = await getSession();
      const tenantId = getTenantId(session);
      if (!session || !tenantId) {
        return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
      }

      if (PermissionService.cannot(session, "payroll.read")) {
        return createApiResponse({ success: false, message: "Forbidden", status: 403 });
      }

      const { searchParams } = new URL(req.url);
      const employeeId = searchParams.get("employeeId");
      const startStr = searchParams.get("startDate");
      const endStr = searchParams.get("endDate");

      if (!employeeId || !startStr || !endStr) {
        return createApiResponse({
          success: false,
          message: "employeeId, startDate, and endDate are required",
          status: 400,
        });
      }

      if (!isValidUuid(employeeId)) {
        return invalidUuidResponse("employeeId");
      }

      if (!ISO_DATE_RE.test(startStr) || !ISO_DATE_RE.test(endStr) || startStr > endStr) {
        return createApiResponse({
          success: false,
          message: "Invalid startDate or endDate (expected YYYY-MM-DD with startDate <= endDate)",
          status: 400,
        });
      }

      const periodStart = new Date(`${startStr}T00:00:00Z`);
      const periodEnd = new Date(`${endStr}T00:00:00Z`);

      const summary = await LeaveService.getPayrollSummary(
        tenantId,
        employeeId,
        periodStart,
        periodEnd
      );

      return createApiResponse({
        success: true,
        message: "Leave payroll summary retrieved successfully",
        data: summary,
      });
    } catch (err: unknown) {
      return handleApiError(
        err,
        "Failed to retrieve leave payroll summary",
        "GET /api/leave/payroll-summary"
      );
    }
  });
}
