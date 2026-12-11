import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, invalidUuidResponse, isValidUuid, parseJsonBody } from "@/lib/api-helpers";
import { SchedulingService } from "@/modules/scheduling/scheduling.service";

const AssignmentSchema = z.object({
  employeeId: z.string().uuid(),
  shiftTemplateId: z.string().uuid(),
  siteId: z.string().uuid().optional().nullable(),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  notes: z.string().max(500).optional(),
});

export async function GET() {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    if (PermissionService.cannot(session, "scheduling.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }
    const assignments = await SchedulingService.listAssignments(tenantId);
    return createApiResponse({ success: true, message: "Shift assignments fetched", data: assignments });
  } catch (error) {
    return handleApiError(error, "Failed to fetch shift assignments", "GET /api/scheduling/assignments");
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    if (PermissionService.cannot(session, "scheduling.manage")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }
    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const parsed = AssignmentSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({ success: false, message: "Validation failed", errors: parsed.error.issues, status: 400 });
    }
    const created = await SchedulingService.createAssignment({
      organizationId: tenantId,
      userId: session.userId,
      ...parsed.data,
    });
    return createApiResponse({ success: true, message: "Shift assigned", data: created, status: 201 });
  } catch (error) {
    return handleApiError(error, "Failed to assign shift", "POST /api/scheduling/assignments");
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    if (PermissionService.cannot(session, "scheduling.manage")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }
    const id = req.nextUrl.searchParams.get("id") || "";
    if (!isValidUuid(id)) return invalidUuidResponse("assignment id");
    await SchedulingService.deleteAssignment(tenantId, id, session.userId);
    return createApiResponse({ success: true, message: "Shift assignment removed" });
  } catch (error) {
    return handleApiError(error, "Failed to remove shift assignment", "DELETE /api/scheduling/assignments");
  }
}
