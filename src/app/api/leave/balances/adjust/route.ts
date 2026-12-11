import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, parseJsonBody } from "@/lib/api-helpers";
import { LeaveLedgerService } from "@/modules/leave/service/leave-ledger.service";

const AdjustSchema = z.object({
  employeeId: z.string().uuid(),
  leaveTypeId: z.string().uuid(),
  year: z.number().int().min(2020).max(2100),
  transactionType: z.enum(["ALLOCATION", "CARRY_FORWARD", "ADJUSTMENT", "ENCASHMENT"]),
  daysDelta: z.number().refine((v) => v !== 0 && Math.abs(v) <= 365, "Invalid daysDelta"),
  reason: z.string().trim().min(3).max(500),
});

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "leave.manage_balances")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const parsed = AdjustSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: parsed.error.issues,
        status: 400,
      });
    }

    const result = await LeaveLedgerService.adjustBalance({
      organizationId: tenantId,
      performedBy: session.userId,
      ...parsed.data,
    });

    return createApiResponse({
      success: true,
      message: "Leave balance adjusted and recorded in ledger",
      data: result,
      status: 201,
    });
  } catch (error) {
    return handleApiError(error, "Failed to adjust leave balance", "POST /api/leave/balances/adjust");
  }
}
