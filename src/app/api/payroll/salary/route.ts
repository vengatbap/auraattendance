import { NextRequest } from "next/server";
import { requireActiveTenantContext } from "@/lib/auth";
import { PermissionService } from "@/modules/permissions/service/permission.service";
import { SalaryService } from "@/modules/payroll/services/salary.service";
import { salarySettingInsertSchema } from "@/modules/payroll/validators";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, parseJsonBody } from "@/lib/api-helpers";

export async function GET() {
  try {
    const user = await requireActiveTenantContext();
    if (PermissionService.cannot(user, "payroll.salary.read")) {
      return createApiResponse({
        success: false,
        message: "Forbidden",
        status: 403,
        errors: { code: "FORBIDDEN" },
      });
    }

    const salaries = await SalaryService.listSalaries(user.organizationId);
    return createApiResponse({
      success: true,
      message: "Salary profiles retrieved successfully",
      data: salaries,
    });
  } catch (error: unknown) {
    return handleApiError(error, "Failed to retrieve salary profiles", "GET /api/payroll/salary");
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireActiveTenantContext();
    if (PermissionService.cannot(user, "payroll.salary.update")) {
      return createApiResponse({
        success: false,
        message: "Forbidden",
        status: 403,
        errors: { code: "FORBIDDEN" },
      });
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const data = salarySettingInsertSchema.parse(bodyResult.data);

    const salary = await SalaryService.configureSalary(
      user.organizationId,
      data.employeeId,
      user.userId,
      data
    );

    return createApiResponse({
      success: true,
      message: "Salary configured successfully",
      data: salary,
      status: 201,
    });
  } catch (error: unknown) {
    return handleApiError(error, "Failed to configure salary", "POST /api/payroll/salary");
  }
}
