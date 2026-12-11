import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, invalidUuidResponse, isValidUuid, parseJsonBody } from "@/lib/api-helpers";
import { EmployeeLifecycleRepository } from "@/modules/employees/repository/employee-lifecycle.repository";

const LifecycleEventSchema = z.object({
  eventType: z.enum([
    "JOINING",
    "PROBATION_START",
    "CONFIRMATION",
    "PROMOTION",
    "TRANSFER",
    "SALARY_REVISION",
    "RESIGNATION",
    "TERMINATION",
    "REJOINING",
  ]),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().max(1000).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "employee.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const { id } = await params;
    if (!isValidUuid(id)) return invalidUuidResponse("employee id");

    const events = await EmployeeLifecycleRepository.listLifecycleEvents(tenantId, id);
    return createApiResponse({ success: true, message: "Lifecycle events fetched", data: events });
  } catch (error) {
    return handleApiError(error, "Failed to fetch lifecycle events", "GET /api/employees/[id]/lifecycle");
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "employee.update")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const { id } = await params;
    if (!isValidUuid(id)) return invalidUuidResponse("employee id");

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const parsed = LifecycleEventSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: parsed.error.issues,
        status: 400,
      });
    }

    const event = await EmployeeLifecycleRepository.recordLifecycleEvent({
      organizationId: tenantId,
      employeeId: id,
      performedBy: session.userId,
      ...parsed.data,
    });

    return createApiResponse({
      success: true,
      message: "Lifecycle event recorded",
      data: event,
      status: 201,
    });
  } catch (error) {
    return handleApiError(error, "Failed to record lifecycle event", "POST /api/employees/[id]/lifecycle");
  }
}
