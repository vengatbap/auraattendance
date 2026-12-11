import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { departmentService } from "@/modules/departments/service/department.service";
import { logger } from "@/lib/logger";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, parseJsonBody, handleApiError } from "@/lib/api-helpers";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return logger.track(`GET /api/departments/${id}`, async () => {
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

      if (PermissionService.cannot(session, "department.read")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      if (!isValidUuid(id)) return invalidUuidResponse("department id");

      const dept = await departmentService.getById(id, tenantId);

      return createApiResponse({
        success: true,
        message: "Department retrieved successfully",
        data: dept,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to retrieve department", `GET /api/departments/${id}`);
    }
  });
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return logger.track(`PUT /api/departments/${id}`, async () => {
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

      if (PermissionService.cannot(session, "department.update")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      if (!isValidUuid(id)) return invalidUuidResponse("department id");

      const bodyResult = await parseJsonBody(req);
      if (bodyResult.error) return bodyResult.error;
      const updated = await departmentService.update(id, tenantId, bodyResult.data, session.userId);

      return createApiResponse({
        success: true,
        message: "Department updated successfully",
        data: updated,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to update department", `PUT /api/departments/${id}`);
    }
  });
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return logger.track(`DELETE /api/departments/${id}`, async () => {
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

      if (PermissionService.cannot(session, "department.archive")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      if (!isValidUuid(id)) return invalidUuidResponse("department id");

      await departmentService.delete(id, tenantId, session.userId);

      return createApiResponse({
        success: true,
        message: "Department deleted successfully",
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to delete department", `DELETE /api/departments/${id}`);
    }
  });
}
