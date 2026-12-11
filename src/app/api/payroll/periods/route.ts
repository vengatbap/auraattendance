import { NextRequest } from "next/server";
import { requireActiveTenantContext } from "@/lib/auth";
import { PermissionService } from "@/modules/permissions/service/permission.service";
import { PayrollService } from "@/modules/payroll/services/payroll.service";
import { payrollPeriodInsertSchema } from "@/modules/payroll/validators";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, parseJsonBody } from "@/lib/api-helpers";

export async function POST(req: NextRequest) {
  try {
    const user = await requireActiveTenantContext();
    if (PermissionService.cannot(user, "payroll.create")) {
      return createApiResponse({
        success: false,
        message: "Forbidden",
        status: 403,
        errors: { code: "FORBIDDEN" },
      });
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const data = payrollPeriodInsertSchema.parse(bodyResult.data);

    const period = await PayrollService.createPeriod(user.organizationId, user.userId, data);

    return createApiResponse({
      success: true,
      message: "Payroll period created successfully",
      data: period,
      status: 201,
    });
  } catch (error: unknown) {
    return handleApiError(error, "Failed to create payroll period", "POST /api/payroll/periods");
  }
}

export async function GET() {
  try {
    const user = await requireActiveTenantContext();
    if (PermissionService.cannot(user, "payroll.read")) {
      return createApiResponse({
        success: false,
        message: "Forbidden",
        status: 403,
        errors: { code: "FORBIDDEN" },
      });
    }

    const periods = await PayrollService.listPeriods(user.organizationId);
    return createApiResponse({
      success: true,
      message: "Payroll periods retrieved successfully",
      data: periods,
    });
  } catch (error: unknown) {
    return handleApiError(error, "Failed to retrieve payroll periods", "GET /api/payroll/periods");
  }
}
