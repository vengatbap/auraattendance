import { NextRequest } from "next/server";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, handleApiError } from "@/lib/api-helpers";
import { requireActiveTenantContext } from "@/lib/auth";
import { PermissionService } from "@/modules/permissions/service/permission.service";
import { PayrollRunRepository } from "@/modules/payroll/repository/payroll-run.repository";
import { PayrollItemRepository } from "@/modules/payroll/repository/payroll-item.repository";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireActiveTenantContext();
    if (PermissionService.cannot(user, "payroll.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403, errors: { code: "FORBIDDEN" } });
    }

    const { id } = await params;
    if (!isValidUuid(id)) {
      return invalidUuidResponse("payroll run id");
    }

    const run = await PayrollRunRepository.findById(id, user.organizationId);
    if (!run) {
      return createApiResponse({ success: false, message: "Payroll run not found", status: 404, errors: { code: "NOT_FOUND" } });
    }

    const items = await PayrollItemRepository.findByRunId(user.organizationId, id);
    return createApiResponse({ success: true, message: "Payroll run retrieved successfully", data: { run, items } });
  } catch (error: unknown) {
    return handleApiError(error, "Failed to retrieve payroll run", "GET /api/payroll/runs/[id]");
  }
}
