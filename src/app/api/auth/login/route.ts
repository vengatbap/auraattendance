import { authService } from "@/modules/auth/service/auth.service";
import { loginSchema } from "@/modules/auth/validator/auth.validator";
import { isAllowed } from "@/lib/rate-limit";
import { createApiResponse } from "@/lib/api-response";
import { parseJsonBody, handleApiError } from "@/lib/api-helpers";

export async function POST(req: Request) {
  try {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
      req.headers.get("x-real-ip") ||
      "127.0.0.1";

    if (!isAllowed(`login:${ip}`, 5, 60 * 1000)) {
      return createApiResponse({
        success: false,
        message: "Too many login attempts. Please try again in a minute.",
        status: 429,
      });
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;

    const parsed = loginSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({
        success: false,
        message: "Invalid input payload",
        errors: parsed.error.issues,
        status: 400,
      });
    }

    const user = await authService.login(parsed.data.email, parsed.data.password, {
      ipAddress: ip,
      userAgent: req.headers.get("user-agent"),
    });

    return createApiResponse({
      success: true,
      message: "Logged in successfully",
      data: {
        user: {
          id: user.id,
          organizationId: user.organizationId,
          email: user.email,
          name: user.name,
          role: user.role,
          isPlatformUser: user.isPlatformUser,
        },
      },
    });
  } catch (error) {
    return handleApiError(error, "Internal server error", "POST /api/auth/login");
  }
}
