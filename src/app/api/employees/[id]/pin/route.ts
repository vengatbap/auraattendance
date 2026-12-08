import { NextRequest, NextResponse } from "next/server";
import { requireActiveTenantContext } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { AuditService } from "@/modules/audit/service/audit.service";
import { db } from "@/db";
import { attendanceCredentials, employees } from "@/db/schema";
import { eq, and, isNull } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { isValidUuid, invalidUuidResponse, parseJsonBody, handleApiError } from "@/lib/api-helpers";

const PinSchema = z.object({
  pin: z.string().regex(/^\d{4,8}$/, "PIN must be 4 to 8 digits").optional(),
  enabled: z.boolean().optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireActiveTenantContext();

    if (PermissionService.cannot(session, "employee.update")) {
      return NextResponse.json({ error: "Forbidden: insufficient permissions" }, { status: 403 });
    }

    const { id: employeeId } = await params;
    if (!isValidUuid(employeeId)) {
      return invalidUuidResponse("employeeId");
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const parsed = PinSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid PIN payload", details: parsed.error.flatten().fieldErrors }, { status: 400 });
    }

    const { pin, enabled } = parsed.data;

    // Verify employee exists and belongs to the active tenant
    const [employee] = await db
      .select({ id: employees.id })
      .from(employees)
      .where(
        and(
          eq(employees.id, employeeId),
          eq(employees.organizationId, session.organizationId),
          isNull(employees.deletedAt)
        )
      )
      .limit(1);

    if (!employee) {
      return NextResponse.json({ error: "Employee not found" }, { status: 404 });
    }

    const [existing] = await db
      .select()
      .from(attendanceCredentials)
      .where(
        and(
          eq(attendanceCredentials.organizationId, session.organizationId),
          eq(attendanceCredentials.employeeId, employeeId)
        )
      )
      .limit(1);

    let pinHash = existing?.pinHash;
    if (pin) {
      pinHash = await bcrypt.hash(pin, 10);
    }

    if (existing) {
      await db
        .update(attendanceCredentials)
        .set({
          pinHash,
          enabled: enabled !== undefined ? enabled : existing.enabled,
          failedAttempts: 0,
          lockedUntil: null,
          updatedAt: new Date(),
        })
        .where(eq(attendanceCredentials.id, existing.id));
    } else {
      if (!pin) {
        return NextResponse.json({ error: "PIN is required for new credential" }, { status: 400 });
      }
      await db.insert(attendanceCredentials).values({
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
      details: { pinChanged: Boolean(pin), enabled: enabled ?? existing?.enabled ?? true },
    });

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    if (err instanceof AppError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return handleApiError(err, "Failed to update employee PIN", "POST /api/employees/[id]/pin");
  }
}
