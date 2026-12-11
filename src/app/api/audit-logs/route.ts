import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/api-helpers";
import { AuditService } from "@/modules/audit/service/audit.service";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({
        success: false,
        message: "Unauthorized",
        status: 401,
      });
    }

    if (PermissionService.cannot(session, "user.read")) {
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

    const logs = await AuditService.listByOrganization(tenantId, limit, offset);

    return createApiResponse({
      success: true,
      message: "Audit logs fetched successfully",
      data: logs,
    });
  } catch (error) {
    return handleApiError(error, "Failed to fetch audit logs", "GET /api/audit-logs");
  }
}
