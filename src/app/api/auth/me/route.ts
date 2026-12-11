import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { authService } from "@/modules/auth/service/auth.service";
import { createApiResponse } from "@/lib/api-response";
import { parseJsonBody, handleApiError } from "@/lib/api-helpers";

const updateProfileSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters").max(255),
});

export async function GET() {
  try {
    const session = await getSession();
    if (!session) {
      return createApiResponse({
        success: false,
        message: "Not authenticated",
        status: 401,
      });
    }

    const user = await authService.getCurrentUser(session.userId);
    const enrichedUser = {
      ...user,
      organizationId: session.supportTenantId || user.organizationId,
      supportTenantId: session.supportTenantId || null,
    };

    return createApiResponse({
      success: true,
      message: "Session user retrieved successfully",
      data: { user: enrichedUser },
    });
  } catch (error) {
    return handleApiError(error, "Failed to load current user", "GET /api/auth/me");
  }
}

export async function PATCH(req: Request) {
  try {
    const session = await getSession();
    if (!session) {
      return createApiResponse({
        success: false,
        message: "Not authenticated",
        status: 401,
      });
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;

    const parsed = updateProfileSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: parsed.error.flatten().fieldErrors,
        status: 400,
      });
    }

    const updated = await authService.updateProfile(
      session.userId,
      getTenantId(session),
      parsed.data
    );

    return createApiResponse({
      success: true,
      message: "Profile updated successfully",
      data: { user: updated },
    });
  } catch (error) {
    return handleApiError(error, "Failed to update profile", "PATCH /api/auth/me");
  }
}
