import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, handleApiError } from "@/lib/api-helpers";
import { attendanceRepository } from "@/modules/attendance/repository/attendance.repository";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    const orgId = getTenantId(session);
    if (!session || !orgId) {
      return createApiResponse({
        success: false,
        message: "Unauthorized",
        status: 401,
      });
    }

    if (PermissionService.cannot(session, "attendance.read")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const rawLimit = Number.parseInt(req.nextUrl.searchParams.get("limit") || "100", 10);
    const rawOffset = Number.parseInt(req.nextUrl.searchParams.get("offset") || "0", 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 100;
    const offset = Number.isFinite(rawOffset) ? Math.max(rawOffset, 0) : 0;

    const date = req.nextUrl.searchParams.get("date");
    const startDate = req.nextUrl.searchParams.get("startDate");
    const endDate = req.nextUrl.searchParams.get("endDate");
    const siteId = req.nextUrl.searchParams.get("siteId");
    const search = req.nextUrl.searchParams.get("search");

    if (siteId && !isValidUuid(siteId)) {
      return invalidUuidResponse("siteId");
    }

    const logs = await attendanceRepository.listLogs({
      organizationId: orgId,
      date,
      startDate,
      endDate,
      siteId,
      search,
      limit,
      offset,
    });

    return createApiResponse({
      success: true,
      message: "Attendance logs retrieved successfully",
      data: logs,
    });
  } catch (error) {
    return handleApiError(error, "Failed to fetch attendance logs", "GET /api/attendance");
  }
}
