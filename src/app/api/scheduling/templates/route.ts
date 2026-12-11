import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, invalidUuidResponse, isValidUuid, parseJsonBody } from "@/lib/api-helpers";
import { SchedulingService } from "@/modules/scheduling/scheduling.service";

const TemplateSchema = z.object({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(2).max(255),
  shiftType: z.enum(["STANDARD", "OVERNIGHT", "ROTATING", "SPLIT", "FLEXIBLE"]).default("STANDARD"),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  breakMinutes: z.number().int().min(0).max(240).default(60),
  graceMinutes: z.number().int().min(0).max(120).default(15),
  minRestHours: z.number().int().min(0).max(24).default(11),
  isOvernight: z.boolean().default(false),
  workDays: z.array(z.number().int().min(0).max(6)).min(1).default([0, 1, 2, 3, 4]),
});

export async function GET() {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    if (PermissionService.cannot(session, "scheduling.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }
    const templates = await SchedulingService.listTemplates(tenantId);
    return createApiResponse({ success: true, message: "Shift templates fetched", data: templates });
  } catch (error) {
    return handleApiError(error, "Failed to fetch shift templates", "GET /api/scheduling/templates");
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
    const parsed = TemplateSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({ success: false, message: "Validation failed", errors: parsed.error.issues, status: 400 });
    }
    const created = await SchedulingService.createTemplate({
      organizationId: tenantId,
      userId: session.userId,
      ...parsed.data,
    });
    return createApiResponse({ success: true, message: "Shift template created", data: created, status: 201 });
  } catch (error) {
    return handleApiError(error, "Failed to create shift template", "POST /api/scheduling/templates");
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
    if (!isValidUuid(id)) return invalidUuidResponse("template id");
    await SchedulingService.deleteTemplate(tenantId, id, session.userId);
    return createApiResponse({ success: true, message: "Shift template archived" });
  } catch (error) {
    return handleApiError(error, "Failed to archive shift template", "DELETE /api/scheduling/templates");
  }
}
