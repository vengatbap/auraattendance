import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { parseJsonBody, handleApiError } from "@/lib/api-helpers";
import { FeatureService, FeatureRegistry } from "@/lib/features";
import { attendanceRepository } from "@/modules/attendance/repository/attendance.repository";

const AdjustmentSchema = z.object({
  attendanceLogId: z.string().uuid(),
  type: z.enum(["check_in_time", "check_out_time", "mark_present", "mark_absent", "missed_punch"]),
  checkInTime: z.string().datetime().optional(),
  checkOutTime: z.string().datetime().optional(),
  date: z.string().date().optional(),
  reason: z.string().trim().min(1, "Reason is required").max(500),
});

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    const orgId = getTenantId(session);
    if (!session || !orgId) {
      return createApiResponse({
        success: false,
        message: "Unauthorized",
        status: 401,
      });
    }

    if (PermissionService.cannot(session, "attendance.adjust")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const isFeatureEnabled = await FeatureService.isEnabled(orgId, FeatureRegistry.ADJUSTMENTS);
    if (!isFeatureEnabled) {
      return createApiResponse({
        success: false,
        message: "Forbidden: adjustments feature is disabled for this organization",
        status: 403,
      });
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const result = AdjustmentSchema.safeParse(bodyResult.data);

    if (!result.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: result.error.issues,
        status: 400,
      });
    }

    const outcome = await attendanceRepository.adjustLog({
      organizationId: orgId,
      userId: session.userId,
      ...result.data,
    });

    return createApiResponse({
      success: true,
      message: outcome.created
        ? "Missed punch added successfully"
        : `${result.data.type} adjusted successfully`,
      data: outcome.log,
      status: outcome.created ? 201 : 200,
    });
  } catch (error) {
    return handleApiError(error, "Failed to adjust attendance", "POST /api/attendance/adjust");
  }
}
