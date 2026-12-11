import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { employeeService } from "@/modules/employees/service/employee.service";
import { logger } from "@/lib/logger";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, parseJsonBody, handleApiError } from "@/lib/api-helpers";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return logger.track(`GET /api/employees/${id}`, async () => {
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

      if (PermissionService.cannot(session, "employee.read")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      if (!isValidUuid(id)) return invalidUuidResponse("employee id");

      const employee = await employeeService.getById(id, tenantId);

      return createApiResponse({
        success: true,
        message: "Employee retrieved successfully",
        data: employee,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to retrieve employee", `GET /api/employees/${id}`);
    }
  });
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return logger.track(`PUT /api/employees/${id}`, async () => {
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

      if (PermissionService.cannot(session, "employee.update")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      if (!isValidUuid(id)) return invalidUuidResponse("employee id");

      const bodyResult = await parseJsonBody(req);
      if (bodyResult.error) return bodyResult.error;
      const updated = await employeeService.update(id, tenantId, bodyResult.data, session.userId);

      return createApiResponse({
        success: true,
        message: "Employee updated successfully",
        data: updated,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to update employee", `PUT /api/employees/${id}`);
    }
  });
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return logger.track(`DELETE /api/employees/${id}`, async () => {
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

      if (PermissionService.cannot(session, "employee.archive")) {
        return createApiResponse({
          success: false,
          message: "Forbidden: insufficient permissions",
          status: 403,
        });
      }

      if (!isValidUuid(id)) return invalidUuidResponse("employee id");

      await employeeService.delete(id, tenantId, session.userId);

      return createApiResponse({
        success: true,
        message: "Employee deleted successfully",
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to delete employee", `DELETE /api/employees/${id}`);
    }
  });
}
