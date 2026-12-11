import { getSession, getTenantId } from "@/lib/auth";
import { inviteAdminSchema } from "@/modules/invitations/validator/invitation.validator";
import { invitationService } from "@/modules/invitations/service/invitation.service";
import { PermissionService } from "@/lib/rbac";
import { logger } from "@/lib/logger";
import { createApiResponse } from "@/lib/api-response";
import { parseJsonBody, handleApiError } from "@/lib/api-helpers";

export async function POST(req: Request) {
  return logger.track("Invite Admin API", async () => {
    try {
      const session = await getSession();
      const tenantId = getTenantId(session);
      if (!session || !tenantId) {
        return createApiResponse({
          success: false,
          message: "Unauthorized",
          status: 401,
        });
      }

      if (PermissionService.cannot(session, "user.invite")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      const bodyResult = await parseJsonBody(req);
      if (bodyResult.error) return bodyResult.error;

      const parsed = inviteAdminSchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return createApiResponse({
          success: false,
          message: "Validation failed",
          errors: parsed.error.flatten().fieldErrors,
          status: 400,
        });
      }

      const { rawToken, ...invitation } = await invitationService.inviteAdmin(
        tenantId,
        parsed.data.email,
        session.userId
      );

      const invitationLink = `${new URL(req.url).origin}/accept-invitation?token=${rawToken}`;

      return createApiResponse({
        success: true,
        message: "Administrator invited successfully.",
        data: {
          invitation: {
            id: invitation.id,
            organizationId: invitation.organizationId,
            email: invitation.email,
            status: invitation.status,
            expiresAt: invitation.expiresAt,
            createdAt: invitation.createdAt,
          },
          invitationLink,
        },
        status: 201,
      });
    } catch (error) {
      return handleApiError(error, "Failed to invite administrator", "POST /api/auth/invite");
    }
  });
}
