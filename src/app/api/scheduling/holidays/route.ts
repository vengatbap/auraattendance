import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, invalidUuidResponse, isValidUuid, parseJsonBody } from "@/lib/api-helpers";
import { SchedulingService } from "@/modules/scheduling/scheduling.service";

const CreateHolidaySchema = z.union([
  z.object({
    seedPreset: z.literal(true),
    countryCode: z.enum(["BH", "SA", "AE", "QA", "KW", "OM", "IN"]),
    regionState: z.enum(["TN", "KL", "KA", "AP", "TS"]).optional().nullable(),
    year: z.number().int().min(2024).max(2035),
  }),
  z.object({
    seedPreset: z.literal(false).optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    name: z.string().trim().min(2).max(255),
    countryCode: z.string().max(8).optional().nullable(),
    regionState: z.string().max(32).optional().nullable(),
    isPaid: z.boolean().optional(),
    overtimeMultiplier: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  }),
]);

export async function GET() {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    if (PermissionService.cannot(session, "scheduling.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }
    const holidays = await SchedulingService.listHolidays(tenantId);
    return createApiResponse({ success: true, message: "Public holidays fetched", data: holidays });
  } catch (error) {
    return handleApiError(error, "Failed to fetch holidays", "GET /api/scheduling/holidays");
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
    const parsed = CreateHolidaySchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({ success: false, message: "Validation failed", errors: parsed.error.issues, status: 400 });
    }

    if (parsed.data.seedPreset) {
      const seeded = await SchedulingService.seedRegionalHolidays({
        organizationId: tenantId,
        userId: session.userId,
        countryCode: parsed.data.countryCode,
        regionState: parsed.data.regionState,
        year: parsed.data.year,
      });
      return createApiResponse({
        success: true,
        message: `Seeded ${seeded.length} regional public holidays`,
        data: seeded,
        status: 201,
      });
    }

    const created = await SchedulingService.createHoliday({
      organizationId: tenantId,
      userId: session.userId,
      ...parsed.data,
    });
    return createApiResponse({ success: true, message: "Public holiday added", data: created, status: 201 });
  } catch (error) {
    return handleApiError(error, "Failed to save public holiday", "POST /api/scheduling/holidays");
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
    if (!isValidUuid(id)) return invalidUuidResponse("holiday id");
    await SchedulingService.deleteHoliday(tenantId, id, session.userId);
    return createApiResponse({ success: true, message: "Holiday removed" });
  } catch (error) {
    return handleApiError(error, "Failed to delete holiday", "DELETE /api/scheduling/holidays");
  }
}
