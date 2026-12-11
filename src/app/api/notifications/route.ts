import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, parseJsonBody } from "@/lib/api-helpers";
import { NotificationService } from "@/modules/notifications/notification.service";

const MarkReadSchema = z.object({
  id: z.string().uuid().optional(),
  markAll: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    const tenantId = getTenantId(session);
    const rawLimit = Number.parseInt(req.nextUrl.searchParams.get("limit") || "30", 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 30;

    const data = await NotificationService.listForUser(session.userId, tenantId, limit);
    return createApiResponse({
      success: true,
      message: "Notifications fetched",
      data,
    });
  } catch (error) {
    return handleApiError(error, "Failed to load notifications", "GET /api/notifications");
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    const tenantId = getTenantId(session);
    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;

    const parsed = MarkReadSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: parsed.error.issues,
        status: 400,
      });
    }

    if (parsed.data.markAll) {
      await NotificationService.markAllRead(session.userId, tenantId);
    } else if (parsed.data.id) {
      await NotificationService.markRead(parsed.data.id, session.userId);
    }

    return createApiResponse({
      success: true,
      message: "Notifications updated",
    });
  } catch (error) {
    return handleApiError(error, "Failed to update notifications", "PATCH /api/notifications");
  }
}
