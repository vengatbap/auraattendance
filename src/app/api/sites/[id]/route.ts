import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { siteService } from "@/modules/sites/service/site.service";
import { logger } from "@/lib/logger";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, parseJsonBody, handleApiError } from "@/lib/api-helpers";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return logger.track(`GET /api/sites/${id}`, async () => {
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

      if (PermissionService.cannot(session, "site.read")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      if (!isValidUuid(id)) return invalidUuidResponse("site id");

      const site = await siteService.getById(id, tenantId);

      return createApiResponse({
        success: true,
        message: "Site retrieved successfully",
        data: site,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to retrieve site", `GET /api/sites/${id}`);
    }
  });
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return logger.track(`PUT /api/sites/${id}`, async () => {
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

      if (PermissionService.cannot(session, "site.update")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      if (!isValidUuid(id)) return invalidUuidResponse("site id");

      const bodyResult = await parseJsonBody(req);
      if (bodyResult.error) return bodyResult.error;
      const updated = await siteService.update(id, tenantId, bodyResult.data, session.userId);

      return createApiResponse({
        success: true,
        message: "Site updated successfully",
        data: updated,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to update site", `PUT /api/sites/${id}`);
    }
  });
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return logger.track(`DELETE /api/sites/${id}`, async () => {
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

      if (PermissionService.cannot(session, "site.archive")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      if (!isValidUuid(id)) return invalidUuidResponse("site id");

      await siteService.delete(id, tenantId, session.userId);

      return createApiResponse({
        success: true,
        message: "Site deleted successfully",
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to delete site", `DELETE /api/sites/${id}`);
    }
  });
}
