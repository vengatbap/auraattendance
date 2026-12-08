import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, handleApiError } from "@/lib/api-helpers";
import { requireActiveTenantContext } from "@/lib/auth";
import { PermissionService } from "@/modules/permissions/service/permission.service";
import { PayrollService } from "@/modules/payroll/services/payroll.service";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireActiveTenantContext();
    if (PermissionService.cannot(user, "payroll.pay")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403, errors: { code: "FORBIDDEN" } });
    }

    const { id } = await params;
    if (!isValidUuid(id)) {
      return invalidUuidResponse("payroll run id");
    }

    const run = await PayrollService.payRun(user.organizationId, id, user.userId);
    return createApiResponse({ success: true, message: "Payroll run marked as paid", data: run });
  } catch (error: unknown) {
    return handleApiError(error, "Failed to mark payroll run as paid", "POST /api/payroll/runs/[id]/pay");
  }
}
