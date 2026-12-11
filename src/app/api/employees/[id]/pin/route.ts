import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { requireActiveTenantContext } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { AuditService } from "@/modules/audit/service/audit.service";
import { employeeRepository } from "@/modules/employees/repository/employee.repository";
import { employeePinRepository } from "@/modules/employees/repository/employee-pin.repository";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, parseJsonBody, handleApiError } from "@/lib/api-helpers";

const WEAK_PINS = new Set(["0000", "1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999", "1234", "4321", "123456", "000000"]);

const PinSchema = z
  .object({
    pin: z.string().regex(/^\d{4,8}$/, "PIN must be 4 to 8 digits").optional(),
    enabled: z.boolean().optional(),
    unlock: z.boolean().optional(),
  })
  .refine(
    (data) => data.pin !== undefined || data.enabled !== undefined || data.unlock === true,
    { message: "Provide a PIN, enabled state, or unlock flag" }
  );

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireActiveTenantContext();
    if (PermissionService.cannot(session, "employee.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const { id: employeeId } = await params;
    if (!isValidUuid(employeeId)) {
      return invalidUuidResponse("employeeId");
    }

    const employee = await employeeRepository.findById(employeeId, session.organizationId);
    if (!employee) {
      return createApiResponse({ success: false, message: "Employee not found", status: 404 });
    }

    const cred = await employeePinRepository.findByEmployee(session.organizationId, employeeId);
    return createApiResponse({
      success: true,
      message: "PIN credential status retrieved",
      data: {
        hasPin: Boolean(cred?.pinHash),
        enabled: cred?.enabled ?? false,
        failedAttempts: cred?.failedAttempts ?? 0,
        lockedUntil: cred?.lockedUntil ?? null,
        lastUsedAt: cred?.lastUsedAt ?? null,
      },
    });
  } catch (err) {
    return handleApiError(err, "Failed to retrieve employee PIN status", "GET /api/employees/[id]/pin");
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireActiveTenantContext();

    if (PermissionService.cannot(session, "employee.update")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const { id: employeeId } = await params;
    if (!isValidUuid(employeeId)) {
      return invalidUuidResponse("employeeId");
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const parsed = PinSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({
        success: false,
        message: parsed.error.issues[0]?.message || "Invalid PIN payload",
        errors: parsed.error.flatten().fieldErrors,
        status: 400,
      });
    }

    const { pin, enabled, unlock } = parsed.data;
    if (pin && WEAK_PINS.has(pin)) {
      return createApiResponse({
        success: false,
        message: "PIN is too weak (avoid repeated or sequential digits like 0000 or 1234).",
        status: 400,
      });
    }

    const employee = await employeeRepository.findById(employeeId, session.organizationId);
    if (!employee) {
      return createApiResponse({ success: false, message: "Employee not found", status: 404 });
    }

    const existing = await employeePinRepository.findByEmployee(session.organizationId, employeeId);
    let pinHash: string | undefined;
    if (pin) {
      pinHash = await bcrypt.hash(pin, 12);
    }

    if (existing) {
      await employeePinRepository.update(existing.id, session.organizationId, {
        pinHash: pinHash ?? undefined,
        enabled: enabled !== undefined ? enabled : undefined,
        resetLockout: Boolean(pin || unlock),
      });
    } else {
      if (!pinHash) {
        return createApiResponse({
          success: false,
          message: "A 4 to 8 digit PIN is required to initialize credentials",
          status: 400,
        });
      }
      await employeePinRepository.create({
        organizationId: session.organizationId,
        employeeId,
        pinHash,
        enabled: enabled !== undefined ? enabled : true,
      });
    }

    await AuditService.log({
      organizationId: session.organizationId,
      userId: session.userId,
      action: existing ? "EMPLOYEE_PIN_UPDATED" : "EMPLOYEE_PIN_CREATED",
      entity: "attendance_credentials",
      entityId: employeeId,
      details: {
        pinChanged: Boolean(pin),
        enabled: enabled ?? existing?.enabled ?? true,
        unlocked: Boolean(unlock),
      },
    });

    return createApiResponse({
      success: true,
      message: existing ? "Employee PIN updated successfully" : "Employee PIN created successfully",
    });
  } catch (err: unknown) {
    return handleApiError(err, "Failed to update employee PIN", "POST /api/employees/[id]/pin");
  }
}
