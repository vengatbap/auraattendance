import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { OperationsService } from "@/modules/operations/service/operations.service";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, parseJsonBody, handleApiError } from "@/lib/api-helpers";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const orgId = getTenantId(session);
    if (!session || !orgId || !session.userId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "attendance.adjust")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const { id } = await params;
    const rawTargetId = id.includes("_") ? id.split("_").slice(1).join("_") : id;
    if (!isValidUuid(rawTargetId)) {
      return invalidUuidResponse("anomaly id");
    }

    const bodyResult = await parseJsonBody<{
      resolutionType?: string;
      reason?: string;
      extraData?: Record<string, unknown>;
    }>(req);
    if (bodyResult.error) return bodyResult.error;

    const { resolutionType, reason, extraData } = bodyResult.data;

    if (!reason || !resolutionType) {
      return createApiResponse({ success: false, message: "Missing required fields: resolutionType and reason", status: 400 });
    }

    await OperationsService.resolve(
      orgId,
      session.userId,
      id,
      resolutionType,
      reason,
      extraData
    );

    return createApiResponse({ success: true, message: "Resolved successfully" });
  } catch (error) {
    if (error instanceof Error && error.message === "Log not found") {
      return createApiResponse({ success: false, message: "Attendance log not found", status: 404 });
    }
    if (error instanceof Error && (error.message.includes("checkOutTime") || error.message.includes("Invalid"))) {
      return createApiResponse({ success: false, message: error.message, status: 400 });
    }
    return handleApiError(error, "Failed to resolve anomaly", "POST /api/operations/[id]/resolve");
  }
}
