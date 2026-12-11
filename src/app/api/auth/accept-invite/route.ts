import { authService } from "@/modules/auth/service/auth.service";
import { acceptInviteSchema } from "@/modules/invitations/validator/invitation.validator";
import { logger } from "@/lib/logger";
import { isAllowed } from "@/lib/rate-limit";
import { createApiResponse } from "@/lib/api-response";
import { parseJsonBody, handleApiError } from "@/lib/api-helpers";

export async function POST(req: Request) {
  return logger.track("Accept Invite API", async () => {
    try {
      const ip =
        req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
        req.headers.get("x-real-ip") ||
        "127.0.0.1";

      if (!isAllowed(`accept_invite:${ip}`, 10, 60 * 60 * 1000)) {
        return createApiResponse({
          success: false,
          message: "Too many invitation acceptance attempts. Please try again later.",
          status: 429,
        });
      }

      const bodyResult = await parseJsonBody(req);
      if (bodyResult.error) return bodyResult.error;

      const parsed = acceptInviteSchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return createApiResponse({
          success: false,
          message: "Validation failed",
          errors: parsed.error.flatten().fieldErrors,
          status: 400,
        });
      }

      const result = await authService.acceptInvitation(parsed.data);

      return createApiResponse({
        success: true,
        message: "Invitation accepted and account created successfully.",
        data: {
          user: {
            id: result.newUser.id,
            name: result.newUser.name,
            email: result.newUser.email,
            role: result.newUser.role,
          },
        },
      });
    } catch (error) {
      return handleApiError(error, "Failed to process invitation", "POST /api/auth/accept-invite");
    }
  });
}
