import { z } from "zod";
import { authService } from "@/modules/auth/service/auth.service";
import { logger } from "@/lib/logger";
import { isAllowed } from "@/lib/rate-limit";
import { createApiResponse } from "@/lib/api-response";
import { parseJsonBody, handleApiError } from "@/lib/api-helpers";

const signupSchema = z.object({
  organizationName: z.string().min(2, "Organization name must be at least 2 characters").max(255),
  organizationSlug: z
    .string()
    .min(2, "Slug must be at least 2 characters")
    .max(120)
    .regex(/^[a-z0-9-]+$/, "Slug must contain only lowercase letters, numbers, and hyphens"),
  ownerName: z.string().min(2, "Owner name must be at least 2 characters").max(255),
  ownerEmail: z.string().email("Invalid email address"),
  ownerPassword: z.string().min(8, "Password must be at least 8 characters"),
});

export async function POST(req: Request) {
  return logger.track("Signup API", async () => {
    try {
      const ip =
        req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
        req.headers.get("x-real-ip") ||
        "127.0.0.1";

      if (!isAllowed(`signup:${ip}`, 5, 60 * 60 * 1000)) {
        return createApiResponse({
          success: false,
          message: "Too many signup attempts. Please try again later.",
          status: 429,
        });
      }

      const bodyResult = await parseJsonBody(req);
      if (bodyResult.error) return bodyResult.error;

      const parsed = signupSchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return createApiResponse({
          success: false,
          message: "Validation failed",
          errors: parsed.error.flatten().fieldErrors,
          status: 400,
        });
      }

      const signupResult = await authService.signup(parsed.data);

      return createApiResponse({
        success: true,
        message: "Organization signed up successfully.",
        data: {
          organization: {
            id: signupResult.org.id,
            name: signupResult.org.name,
            slug: signupResult.org.slug,
          },
          owner: {
            id: signupResult.owner.id,
            name: signupResult.owner.name,
            email: signupResult.owner.email,
            role: signupResult.owner.role,
          },
        },
        status: 201,
      });
    } catch (error) {
      return handleApiError(error, "Failed to complete signup", "POST /api/auth/signup");
    }
  });
}
