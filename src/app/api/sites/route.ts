import { getSession, getTenantId } from "@/lib/auth";
import { siteService } from "@/modules/sites/service/site.service";
import { logger } from "@/lib/logger";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, parseJsonBody } from "@/lib/api-helpers";

export async function GET() {
  return logger.track("GET /api/sites", async () => {
    try {
      const session = await getSession();
      const organizationId = getTenantId(session);
      if (!session || !organizationId) {
        return createApiResponse({
          success: false,
          message: "Unauthorized",
          status: 401,
        });
      }

      if (PermissionService.cannot(session, "site.read")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      const list = await siteService.list(organizationId);
      return createApiResponse({
        success: true,
        message: "Sites retrieved successfully",
        data: list,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to retrieve sites", "GET /api/sites");
    }
  });
}

export async function POST(req: Request) {
  return logger.track("POST /api/sites", async () => {
    try {
      const session = await getSession();
      const orgId = getTenantId(session);
      if (!session || !orgId) {
        return createApiResponse({
          success: false,
          message: "Unauthorized",
          status: 401,
        });
      }

      if (PermissionService.cannot(session, "site.create")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      const bodyResult = await parseJsonBody(req);
      if (bodyResult.error) return bodyResult.error;
      const site = await siteService.create(orgId, bodyResult.data, session.userId);

      return createApiResponse({
        success: true,
        message: "Site created successfully",
        data: site,
        status: 201,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to create site", "POST /api/sites");
    }
  });
}
