import { NextRequest } from "next/server";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, handleApiError } from "@/lib/api-helpers";
import { requireActiveTenantContext } from "@/lib/auth";
import { PermissionService } from "@/modules/permissions/service/permission.service";
import { PayrollService } from "@/modules/payroll/services/payroll.service";

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireActiveTenantContext();
    if (PermissionService.cannot(user, "payroll.approve")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403, errors: { code: "FORBIDDEN" } });
    }

    const { id } = await params;
    if (!isValidUuid(id)) {
      return invalidUuidResponse("payroll run id");
    }

    const run = await PayrollService.approveRun(user.organizationId, id, user.userId);
    return createApiResponse({ success: true, message: "Payroll run approved successfully", data: run });
  } catch (error: unknown) {
    return handleApiError(error, "Failed to approve payroll run", "POST /api/payroll/runs/[id]/approve");
  }
}
