import { NextRequest } from "next/server";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, handleApiError } from "@/lib/api-helpers";
import { requireActiveTenantContext } from "@/lib/auth";
import { PermissionService } from "@/modules/permissions/service/permission.service";
import { SalaryService } from "@/modules/payroll/services/salary.service";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ employeeId: string }> }
) {
  try {
    const user = await requireActiveTenantContext();
    if (PermissionService.cannot(user, "payroll.salary.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403, errors: { code: "FORBIDDEN" } });
    }

    const { employeeId } = await params;
    if (!isValidUuid(employeeId)) {
      return invalidUuidResponse("employeeId");
    }

    const salary = await SalaryService.getSalary(user.organizationId, employeeId);
    return createApiResponse({ success: true, message: "Salary settings retrieved successfully", data: salary });
  } catch (error: unknown) {
    return handleApiError(error, "Failed to retrieve salary settings", "GET /api/payroll/salary/[employeeId]");
  }
}
