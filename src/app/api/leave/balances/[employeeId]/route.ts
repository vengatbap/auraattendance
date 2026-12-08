import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { LeaveBalanceService } from "@/modules/leave/service/leave-balance.service";
import { logger } from "@/lib/logger";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, handleApiError } from "@/lib/api-helpers";

export async function GET(req: NextRequest, { params }: { params: Promise<{ employeeId: string }> }) {
  const resolvedParams = await params;
  return logger.track(`GET /api/leave/balances/${resolvedParams.employeeId}`, async () => {
    try {
      const session = await getSession();
      const tenantId = getTenantId(session);
      if (!session || !tenantId) {
        return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
      }

      if (PermissionService.cannot(session, "leave.read")) {
        return createApiResponse({ success: false, message: "Forbidden", status: 403 });
      }

      if (!isValidUuid(resolvedParams.employeeId)) {
        return invalidUuidResponse("employeeId");
      }

      const { searchParams } = new URL(req.url);
      const rawYear = searchParams.get("year");
      const year = rawYear ? parseInt(rawYear, 10) : new Date().getFullYear();
      if (Number.isNaN(year) || year < 2000 || year > 2100) {
        return createApiResponse({ success: false, message: "Invalid year parameter", status: 400 });
      }

      const balances = await LeaveBalanceService.getEmployeeBalances(tenantId, resolvedParams.employeeId, year);

      return createApiResponse({
        success: true,
        message: "Leave balances retrieved successfully",
        data: balances,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to retrieve leave balances", `GET /api/leave/balances/${resolvedParams.employeeId}`);
    }
  });
}
