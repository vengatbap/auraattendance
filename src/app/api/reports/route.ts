import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/api-helpers";

export async function GET() {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }

    if (PermissionService.cannot(session, "report.read")) {
      return createApiResponse({ success: false, message: "Forbidden: insufficient permissions", status: 403 });
    }

    return createApiResponse({
      success: true,
      message: "Available reports retrieved successfully",
      data: {
        domains: [
          { id: "attendance", name: "Attendance Report", exportUrl: "/api/reports/export?domain=attendance" },
          { id: "leave", name: "Leave Report", exportUrl: "/api/reports/export?domain=leave" },
          { id: "payroll_summary", name: "Payroll Summary", exportUrl: "/api/reports/export?domain=payroll_summary" },
          { id: "payslip", name: "Payslips Export", exportUrl: "/api/reports/export?domain=payslip" },
        ],
      },
    });
  } catch (error) {
    return handleApiError(error, "Failed to retrieve reports catalog", "GET /api/reports");
  }
}
