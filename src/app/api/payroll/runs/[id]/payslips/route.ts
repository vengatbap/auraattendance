import { NextRequest } from "next/server";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, handleApiError } from "@/lib/api-helpers";
import { requireActiveTenantContext } from "@/lib/auth";
import { PermissionService } from "@/modules/permissions/service/permission.service";
import { PayslipRepository } from "@/modules/payroll/repository/payslip.repository";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireActiveTenantContext();
    if (PermissionService.cannot(user, "payroll.payslip.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403, errors: { code: "FORBIDDEN" } });
    }

    const { id } = await params;
    if (!isValidUuid(id)) {
      return invalidUuidResponse("payroll run id");
    }

    const payslips = await PayslipRepository.findByRunId(user.organizationId, id);
    return createApiResponse({ success: true, message: "Payslips retrieved successfully", data: payslips });
  } catch (error: unknown) {
    return handleApiError(error, "Failed to retrieve payslips", "GET /api/payroll/runs/[id]/payslips");
  }
}
