import { db } from "@/db";
import {
  employees,
  publicHolidays,
  shiftAssignments,
  shiftTemplates,
  sites,
} from "@/db/schema";
import { and, desc, eq, isNull, lte, gte, or } from "drizzle-orm";
import { AppError, ConflictError, NotFoundError } from "@/lib/errors";
import { AuditService } from "@/modules/audit/service/audit.service";
import { ComplianceService } from "@/modules/compliance/compliance.service";
import type { SouthIndiaStateCode } from "@/modules/compliance/types";

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map((v) => Number.parseInt(v, 10));
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    throw new AppError(`Invalid HH:MM time format: ${hhmm}`, 400, "INVALID_TIME");
  }
  return h * 60 + m;
}

/**
 * Calculates net scheduled working minutes for standard or overnight shifts.
 */
export function calculateShiftDurationMinutes(
  startTime: string,
  endTime: string,
  breakMinutes = 0,
  isOvernight = false
): number {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  let grossMinutes = end - start;
  if (grossMinutes <= 0 || isOvernight) {
    if (end <= start) grossMinutes = 24 * 60 - start + end;
  }
  return Math.max(0, grossMinutes - Math.max(0, breakMinutes));
}

/**
 * Validates that the gap between a previous shift end and next shift start meets minRestHours.
 */
export function validateRestPeriodHours(
  previousShiftEnd: Date,
  nextShiftStart: Date,
  minRestHours = 11
): { valid: boolean; actualRestHours: number } {
  const diffHours = (nextShiftStart.getTime() - previousShiftEnd.getTime()) / (1000 * 60 * 60);
  return {
    valid: diffHours >= minRestHours,
    actualRestHours: Number(diffHours.toFixed(2)),
  };
}

/**
 * Reconciles an attendance punch against a shift template and holiday status.
 */
export function reconcileAttendanceAgainstShift(params: {
  checkInTime: Date;
  checkOutTime: Date;
  scheduledDurationMinutes: number;
  isPublicHoliday?: boolean;
  isWeeklyOff?: boolean;
  holidayOvertimeMultiplier?: number;
}) {
  const workedMinutes = Math.max(
    0,
    Math.round((params.checkOutTime.getTime() - params.checkInTime.getTime()) / 60000)
  );
  if (params.isPublicHoliday || params.isWeeklyOff) {
    const otHours = Number((workedMinutes / 60).toFixed(2));
    return {
      regularHours: 0,
      overtimeHours: otHours,
      overtimeMultiplier: params.isPublicHoliday ? params.holidayOvertimeMultiplier ?? 2.0 : 1.5,
    };
  }

  const regularMinutes = Math.min(workedMinutes, params.scheduledDurationMinutes);
  const overtimeMinutes = Math.max(0, workedMinutes - params.scheduledDurationMinutes);
  return {
    regularHours: Number((regularMinutes / 60).toFixed(2)),
    overtimeHours: Number((overtimeMinutes / 60).toFixed(2)),
    overtimeMultiplier: 1.25,
  };
}

export class SchedulingService {
  static async listTemplates(organizationId: string) {
    return db
      .select()
      .from(shiftTemplates)
      .where(and(eq(shiftTemplates.organizationId, organizationId), isNull(shiftTemplates.deletedAt)))
      .orderBy(shiftTemplates.name);
  }

  static async createTemplate(params: {
    organizationId: string;
    userId: string;
    code: string;
    name: string;
    shiftType: "STANDARD" | "OVERNIGHT" | "ROTATING" | "SPLIT" | "FLEXIBLE";
    startTime: string;
    endTime: string;
    breakMinutes: number;
    graceMinutes: number;
    minRestHours: number;
    isOvernight: boolean;
    workDays: number[];
  }) {
    // Validate HH:MM formats
    parseTimeToMinutes(params.startTime);
    parseTimeToMinutes(params.endTime);

    const [created] = await db
      .insert(shiftTemplates)
      .values({
        organizationId: params.organizationId,
        code: params.code.trim().toUpperCase(),
        name: params.name.trim(),
        shiftType: params.shiftType,
        startTime: params.startTime,
        endTime: params.endTime,
        breakMinutes: params.breakMinutes,
        graceMinutes: params.graceMinutes,
        minRestHours: params.minRestHours,
        isOvernight: params.isOvernight,
        workDays: params.workDays,
      })
      .returning();

    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.userId,
      action: "SHIFT_TEMPLATE_CREATED",
      entity: "shift_templates",
      entityId: created.id,
      details: { code: created.code, name: created.name, shiftType: created.shiftType },
    });

    return created;
  }

  static async deleteTemplate(organizationId: string, id: string, userId: string) {
    const [updated] = await db
      .update(shiftTemplates)
      .set({ deletedAt: new Date(), isActive: false, updatedAt: new Date() })
      .where(
        and(
          eq(shiftTemplates.id, id),
          eq(shiftTemplates.organizationId, organizationId),
          isNull(shiftTemplates.deletedAt)
        )
      )
      .returning();
    if (!updated) throw new NotFoundError("Shift template not found");

    await AuditService.log({
      organizationId,
      userId,
      action: "SHIFT_TEMPLATE_ARCHIVED",
      entity: "shift_templates",
      entityId: id,
    });
  }

  static async listAssignments(organizationId: string) {
    return db
      .select({
        assignment: shiftAssignments,
        employee: { id: employees.id, name: employees.name, employeeCode: employees.employeeCode },
        template: shiftTemplates,
        site: { id: sites.id, name: sites.name },
      })
      .from(shiftAssignments)
      .innerJoin(employees, eq(shiftAssignments.employeeId, employees.id))
      .innerJoin(shiftTemplates, eq(shiftAssignments.shiftTemplateId, shiftTemplates.id))
      .leftJoin(sites, eq(shiftAssignments.siteId, sites.id))
      .where(eq(shiftAssignments.organizationId, organizationId))
      .orderBy(desc(shiftAssignments.effectiveDate))
      .limit(200);
  }

  static async createAssignment(params: {
    organizationId: string;
    userId: string;
    employeeId: string;
    shiftTemplateId: string;
    siteId?: string | null;
    effectiveDate: string;
    endDate?: string | null;
    notes?: string;
  }) {
    if (params.endDate && params.endDate < params.effectiveDate) {
      throw new AppError("endDate must be on or after effectiveDate", 400, "INVALID_DATE_RANGE");
    }

    const assignment = await db.transaction(async (tx) => {
      const [emp] = await tx
        .select({ id: employees.id })
        .from(employees)
        .where(
          and(
            eq(employees.id, params.employeeId),
            eq(employees.organizationId, params.organizationId),
            isNull(employees.deletedAt)
          )
        )
        .limit(1);
      if (!emp) throw new NotFoundError("Employee not found");

      const [tpl] = await tx
        .select()
        .from(shiftTemplates)
        .where(
          and(
            eq(shiftTemplates.id, params.shiftTemplateId),
            eq(shiftTemplates.organizationId, params.organizationId),
            isNull(shiftTemplates.deletedAt)
          )
        )
        .limit(1);
      if (!tpl) throw new NotFoundError("Shift template not found");

      // Shift conflict detection: check for overlapping active assignments for the same employee
      const effectiveEnd = params.endDate || "9999-12-31";
      const overlapping = await tx
        .select({ id: shiftAssignments.id })
        .from(shiftAssignments)
        .where(
          and(
            eq(shiftAssignments.organizationId, params.organizationId),
            eq(shiftAssignments.employeeId, params.employeeId),
            eq(shiftAssignments.status, "PUBLISHED"),
            lte(shiftAssignments.effectiveDate, effectiveEnd),
            or(
              isNull(shiftAssignments.endDate),
              gte(shiftAssignments.endDate, params.effectiveDate)
            )
          )
        )
        .limit(1);

      if (overlapping.length > 0) {
        throw new ConflictError(
          "Shift conflict detected: employee already has an overlapping published shift assignment."
        );
      }

      const [created] = await tx
        .insert(shiftAssignments)
        .values({
          organizationId: params.organizationId,
          employeeId: params.employeeId,
          shiftTemplateId: params.shiftTemplateId,
          siteId: params.siteId ?? null,
          effectiveDate: params.effectiveDate,
          endDate: params.endDate ?? null,
          status: "PUBLISHED",
          notes: params.notes ?? null,
          createdBy: params.userId,
        })
        .returning();

      return created;
    });

    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.userId,
      action: "SHIFT_ASSIGNMENT_CREATED",
      entity: "shift_assignments",
      entityId: assignment.id,
      details: {
        employeeId: params.employeeId,
        shiftTemplateId: params.shiftTemplateId,
        effectiveDate: params.effectiveDate,
      },
    });

    return assignment;
  }

  static async deleteAssignment(organizationId: string, id: string, userId: string) {
    const [deleted] = await db
      .delete(shiftAssignments)
      .where(and(eq(shiftAssignments.id, id), eq(shiftAssignments.organizationId, organizationId)))
      .returning();
    if (!deleted) throw new NotFoundError("Shift assignment not found");

    await AuditService.log({
      organizationId,
      userId,
      action: "SHIFT_ASSIGNMENT_DELETED",
      entity: "shift_assignments",
      entityId: id,
    });
  }

  static async listHolidays(organizationId: string) {
    return db
      .select()
      .from(publicHolidays)
      .where(eq(publicHolidays.organizationId, organizationId))
      .orderBy(publicHolidays.date);
  }

  static async createHoliday(params: {
    organizationId: string;
    userId: string;
    date: string;
    name: string;
    countryCode?: string | null;
    regionState?: string | null;
    isPaid?: boolean;
    overtimeMultiplier?: string;
  }) {
    const [created] = await db
      .insert(publicHolidays)
      .values({
        organizationId: params.organizationId,
        date: params.date,
        name: params.name.trim(),
        countryCode: params.countryCode ?? null,
        regionState: params.regionState ?? null,
        isPaid: params.isPaid ?? true,
        overtimeMultiplier: params.overtimeMultiplier ?? "2.00",
      })
      .onConflictDoNothing()
      .returning();

    if (!created) {
      throw new ConflictError(`A public holiday already exists on ${params.date}`);
    }

    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.userId,
      action: "PUBLIC_HOLIDAY_CREATED",
      entity: "public_holidays",
      entityId: created.id,
      details: { date: params.date, name: params.name },
    });

    return created;
  }

  static async seedRegionalHolidays(params: {
    organizationId: string;
    userId: string;
    countryCode: string;
    regionState?: SouthIndiaStateCode | null;
    year: number;
  }) {
    const presets = ComplianceService.getPresetHolidaysForYear(
      params.countryCode,
      params.year,
      params.regionState
    );

    const inserted = await db
      .insert(publicHolidays)
      .values(
        presets.map((h) => ({
          organizationId: params.organizationId,
          date: h.date,
          name: h.name,
          countryCode: h.countryCode,
          regionState: h.regionState,
          isPaid: true,
          overtimeMultiplier: "2.00",
        }))
      )
      .onConflictDoNothing()
      .returning();

    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.userId,
      action: "PUBLIC_HOLIDAYS_SEEDED",
      entity: "public_holidays",
      details: { countryCode: params.countryCode, regionState: params.regionState, year: params.year, count: inserted.length },
    });

    return inserted;
  }

  static async deleteHoliday(organizationId: string, id: string, userId: string) {
    const [deleted] = await db
      .delete(publicHolidays)
      .where(and(eq(publicHolidays.id, id), eq(publicHolidays.organizationId, organizationId)))
      .returning();
    if (!deleted) throw new NotFoundError("Holiday not found");

    await AuditService.log({
      organizationId,
      userId,
      action: "PUBLIC_HOLIDAY_DELETED",
      entity: "public_holidays",
      entityId: id,
    });
  }
}
