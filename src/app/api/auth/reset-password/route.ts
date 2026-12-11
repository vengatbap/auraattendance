import { authService } from "@/modules/auth/service/auth.service";
import { resetPasswordSchema } from "@/modules/auth/validator/auth.validator";
import { logger } from "@/lib/logger";
import { isAllowed } from "@/lib/rate-limit";
import { createApiResponse } from "@/lib/api-response";
import { parseJsonBody, handleApiError } from "@/lib/api-helpers";

export async function POST(req: Request) {
  return logger.track("Reset Password API", async () => {
    try {
      const ip =
        req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
        req.headers.get("x-real-ip") ||
        "127.0.0.1";

      if (!isAllowed(`reset_password:${ip}`, 5, 60 * 60 * 1000)) {
        return createApiResponse({
          success: false,
          message: "Too many password reset attempts. Please try again later.",
          status: 429,
        });
      }

      const bodyResult = await parseJsonBody(req);
      if (bodyResult.error) return bodyResult.error;

      const parsed = resetPasswordSchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return createApiResponse({
          success: false,
          message: "Validation failed",
          errors: parsed.error.flatten().fieldErrors,
          status: 400,
        });
      }

      await authService.resetPassword(parsed.data.token, parsed.data.password);

      return createApiResponse({
        success: true,
        message: "Password has been reset successfully. You can now login.",
      });
    } catch (error) {
      return handleApiError(error, "Failed to reset password", "POST /api/auth/reset-password");
    }
  });
}
