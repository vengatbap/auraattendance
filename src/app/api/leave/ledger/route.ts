import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, invalidUuidResponse, isValidUuid } from "@/lib/api-helpers";
import { LeaveLedgerService } from "@/modules/leave/service/leave-ledger.service";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "leave.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const employeeId = req.nextUrl.searchParams.get("employeeId") || undefined;
    if (employeeId && !isValidUuid(employeeId)) return invalidUuidResponse("employeeId");

    const yearRaw = req.nextUrl.searchParams.get("year");
    const year = yearRaw ? Number.parseInt(yearRaw, 10) : undefined;
    const rawLimit = Number.parseInt(req.nextUrl.searchParams.get("limit") || "100", 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 100;

    const entries = await LeaveLedgerService.listLedger({
      organizationId: tenantId,
      employeeId,
      year: year && Number.isFinite(year) ? year : undefined,
      limit,
    });

    return createApiResponse({
      success: true,
      message: "Leave ledger retrieved",
      data: entries,
    });
  } catch (error) {
    return handleApiError(error, "Failed to retrieve leave ledger", "GET /api/leave/ledger");
  }
}
