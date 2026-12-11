import { db } from "@/db";
import {
  attendanceAdjustments,
  attendanceLogs,
  auditLogs,
  employees,
  faceProfiles,
  organizations,
  payrollPeriods,
  sites,
  users,
} from "@/db/schema";
import { and, eq, lt, isNull, desc, sql, gte, lte, ilike, or, type SQL } from "drizzle-orm";
import { AttendanceLogEntity } from "../types";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";

export class AttendanceRepository {
  async findTodayByEmployee(
    organizationId: string,
    employeeId: string,
    dateString: string
  ): Promise<AttendanceLogEntity | null> {
    const [result] = await db
      .select()
      .from(attendanceLogs)
      .where(
        and(
          eq(attendanceLogs.organizationId, organizationId),
          eq(attendanceLogs.employeeId, employeeId),
          eq(attendanceLogs.date, dateString)
        )
      )
      .limit(1);
    return result ?? null;
  }

  async findPendingPreviousDays(
    organizationId: string,
    employeeId: string,
    todayDateString: string
  ): Promise<AttendanceLogEntity[]> {
    return db
      .select()
      .from(attendanceLogs)
      .where(
        and(
          eq(attendanceLogs.organizationId, organizationId),
          eq(attendanceLogs.employeeId, employeeId),
          isNull(attendanceLogs.checkOutTime),
          lt(attendanceLogs.date, todayDateString)
        )
      );
  }

  async create(
    organizationId: string,
    data: typeof attendanceLogs.$inferInsert
  ): Promise<AttendanceLogEntity> {
    const [result] = await db
      .insert(attendanceLogs)
      .values({
        ...data,
        organizationId,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning();
    return result;
  }

  async update(
    id: string,
    organizationId: string,
    data: Partial<typeof attendanceLogs.$inferInsert>
  ): Promise<AttendanceLogEntity> {
    const [current] = await db
      .select()
      .from(attendanceLogs)
      .where(
        and(
          eq(attendanceLogs.id, id),
          eq(attendanceLogs.organizationId, organizationId)
        )
      )
      .limit(1);

    if (!current) throw new NotFoundError("Attendance log not found");
    const currentVersion = current.version ?? 1;

    const [result] = await db
      .update(attendanceLogs)
      .set({
        ...data,
        version: currentVersion + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(attendanceLogs.id, id),
          eq(attendanceLogs.organizationId, organizationId),
          eq(attendanceLogs.version, currentVersion)
        )
      )
      .returning();

    if (!result) {
      throw new ConflictError("Concurrent modification detected. Please reload and try again.");
    }
    return result;
  }

  async getDashboardData(orgId: string, todayDateString: string) {
    const [
      adminCount,
      siteCount,
      employeeCount,
      todayAttendance,
      recentPunches,
      faceCount,
      orgDetails,
    ] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)` })
        .from(users)
        .where(eq(users.organizationId, orgId))
        .then((res) => Number(res[0].count)),
      db
        .select({ count: sql<number>`count(*)` })
        .from(sites)
        .where(and(eq(sites.organizationId, orgId), isNull(sites.deletedAt)))
        .then((res) => Number(res[0].count)),
      db
        .select({ count: sql<number>`count(*)` })
        .from(employees)
        .where(and(eq(employees.organizationId, orgId), isNull(employees.deletedAt)))
        .then((res) => Number(res[0].count)),
      db
        .select()
        .from(attendanceLogs)
        .where(and(eq(attendanceLogs.organizationId, orgId), eq(attendanceLogs.date, todayDateString))),
      db
        .select({
          id: attendanceLogs.id,
          employeeName: employees.name,
          employeeCode: employees.employeeCode,
          checkInTime: attendanceLogs.checkInTime,
          checkOutTime: attendanceLogs.checkOutTime,
          status: attendanceLogs.status,
        })
        .from(attendanceLogs)
        .innerJoin(employees, eq(attendanceLogs.employeeId, employees.id))
        .where(eq(attendanceLogs.organizationId, orgId))
        .orderBy(desc(attendanceLogs.createdAt))
        .limit(5),
      db
        .select({ count: sql<number>`count(*)` })
        .from(faceProfiles)
        .where(eq(faceProfiles.organizationId, orgId))
        .then((res) => Number(res[0].count)),
      db
        .select()
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .limit(1)
        .then((res) => res[0]),
    ]);

    return {
      adminCount,
      siteCount,
      employeeCount,
      todayAttendance,
      recentPunches,
      faceCount,
      orgDetails,
    };
  }

  async listLogs(params: {
    organizationId: string;
    date?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    siteId?: string | null;
    search?: string | null;
    limit: number;
    offset: number;
  }) {
    const conditions: SQL[] = [
      eq(attendanceLogs.organizationId, params.organizationId),
      isNull(attendanceLogs.deletedAt),
    ];
    if (params.date) conditions.push(eq(attendanceLogs.date, params.date));
    if (params.startDate) conditions.push(gte(attendanceLogs.date, params.startDate));
    if (params.endDate) conditions.push(lte(attendanceLogs.date, params.endDate));
    if (params.siteId) conditions.push(eq(attendanceLogs.siteId, params.siteId));
    if (params.search) {
      const pattern = `%${params.search}%`;
      const searchExpr = or(
        ilike(employees.name, pattern),
        ilike(employees.employeeCode, pattern),
        ilike(employees.governmentId, pattern),
        ilike(sites.name, pattern)
      );
      if (searchExpr) conditions.push(searchExpr);
    }

    return db
      .select({ log: attendanceLogs, employee: employees, site: sites })
      .from(attendanceLogs)
      .leftJoin(employees, eq(attendanceLogs.employeeId, employees.id))
      .leftJoin(sites, eq(attendanceLogs.siteId, sites.id))
      .where(and(...conditions))
      .orderBy(desc(attendanceLogs.date), desc(attendanceLogs.createdAt))
      .limit(params.limit)
      .offset(params.offset);
  }

  async adjustLog(params: {
    organizationId: string;
    userId: string;
    attendanceLogId: string;
    type: "check_in_time" | "check_out_time" | "mark_present" | "mark_absent" | "missed_punch";
    checkInTime?: string;
    checkOutTime?: string;
    date?: string;
    reason: string;
  }) {
    return db.transaction(async (tx) => {
      const [attendanceLog] = await tx
        .select()
        .from(attendanceLogs)
        .where(
          and(
            eq(attendanceLogs.id, params.attendanceLogId),
            eq(attendanceLogs.organizationId, params.organizationId),
            isNull(attendanceLogs.deletedAt)
          )
        )
        .limit(1);

      if (!attendanceLog) {
        throw new NotFoundError("Attendance log not found");
      }

      const targetDate = params.type === "missed_punch" && params.date ? params.date : attendanceLog.date;

      // Block mutations against LOCKED payroll periods
      const [lockedPeriod] = await tx
        .select({ id: payrollPeriods.id, name: payrollPeriods.name })
        .from(payrollPeriods)
        .where(
          and(
            eq(payrollPeriods.organizationId, params.organizationId),
            eq(payrollPeriods.status, "LOCKED"),
            isNull(payrollPeriods.deletedAt),
            lte(payrollPeriods.periodStart, targetDate),
            gte(payrollPeriods.periodEnd, targetDate)
          )
        )
        .limit(1);

      if (lockedPeriod) {
        throw new ConflictError(
          `Cannot adjust attendance for ${targetDate}: payroll period "${lockedPeriod.name}" is LOCKED.`
        );
      }

      const [employee] = await tx
        .select({ name: employees.name })
        .from(employees)
        .where(
          and(
            eq(employees.id, attendanceLog.employeeId),
            eq(employees.organizationId, params.organizationId)
          )
        )
        .limit(1);

      if (params.type === "missed_punch") {
        if (!params.date || !params.checkInTime) {
          throw new ValidationError("date and checkInTime are required for missed_punch");
        }
        const parsedIn = new Date(params.checkInTime);
        const parsedOut = params.checkOutTime ? new Date(params.checkOutTime) : null;
        if (parsedOut && parsedOut <= parsedIn) {
          throw new ValidationError("checkOutTime must be after checkInTime");
        }

        const [created] = await tx
          .insert(attendanceLogs)
          .values({
            organizationId: attendanceLog.organizationId,
            employeeId: attendanceLog.employeeId,
            siteId: attendanceLog.siteId,
            date: params.date,
            checkInTime: parsedIn,
            checkOutTime: parsedOut,
            status: "present",
            authenticationMethod: "MANUAL",
            version: 1,
          })
          .returning();

        await tx.insert(auditLogs).values({
          organizationId: attendanceLog.organizationId,
          userId: params.userId,
          action: "create_missed_punch",
          entity: "attendance_logs",
          entityId: created.id,
          details: {
            originalLogId: params.attendanceLogId,
            date: params.date,
            checkInTime: params.checkInTime,
            checkOutTime: params.checkOutTime ?? null,
            reason: params.reason,
          },
        });

        await tx.insert(attendanceAdjustments).values({
          organizationId: attendanceLog.organizationId,
          attendanceLogId: created.id,
          adjustedByUserId: params.userId,
          type: params.type,
          reason: params.reason,
          before: attendanceLog,
          after: created,
        });

        return { created: true, log: created };
      }

      const currentVersion = attendanceLog.version ?? 1;
      const updateData: Partial<typeof attendanceLogs.$inferInsert> = { updatedAt: new Date() };

      let effectiveIn = attendanceLog.checkInTime;
      let effectiveOut = attendanceLog.checkOutTime;

      switch (params.type) {
        case "check_in_time":
          if (!params.checkInTime) throw new ValidationError("checkInTime required for check_in_time adjustment");
          effectiveIn = new Date(params.checkInTime);
          updateData.checkInTime = effectiveIn;
          break;
        case "check_out_time":
          if (!params.checkOutTime) throw new ValidationError("checkOutTime required for check_out_time adjustment");
          effectiveOut = new Date(params.checkOutTime);
          updateData.checkOutTime = effectiveOut;
          break;
        case "mark_present":
          updateData.status = "present";
          break;
        case "mark_absent":
          updateData.status = "absent";
          break;
      }

      if (effectiveIn && effectiveOut && effectiveOut <= effectiveIn) {
        throw new ValidationError("checkOutTime must be after checkInTime");
      }

      const [updatedLog] = await tx
        .update(attendanceLogs)
        .set({
          ...updateData,
          version: currentVersion + 1,
        })
        .where(
          and(
            eq(attendanceLogs.id, params.attendanceLogId),
            eq(attendanceLogs.organizationId, params.organizationId),
            eq(attendanceLogs.version, currentVersion)
          )
        )
        .returning();

      if (!updatedLog) {
        throw new ConflictError(
          "Concurrent update detected. The record has been modified by another process. Please reload and try again."
        );
      }

      await tx.insert(auditLogs).values({
        organizationId: attendanceLog.organizationId,
        userId: params.userId,
        action: `adjust_${params.type}`,
        entity: "attendance_logs",
        entityId: params.attendanceLogId,
        details: {
          employeeId: attendanceLog.employeeId,
          employeeName: employee?.name,
          adjustmentType: params.type,
          previousCheckInTime: attendanceLog.checkInTime,
          previousCheckOutTime: attendanceLog.checkOutTime,
          previousStatus: attendanceLog.status,
          newCheckInTime: updateData.checkInTime ?? attendanceLog.checkInTime,
          newCheckOutTime: updateData.checkOutTime ?? attendanceLog.checkOutTime,
          newStatus: updateData.status ?? attendanceLog.status,
          reason: params.reason,
        },
      });

      await tx.insert(attendanceAdjustments).values({
        organizationId: attendanceLog.organizationId,
        attendanceLogId: params.attendanceLogId,
        adjustedByUserId: params.userId,
        type: params.type,
        reason: params.reason,
        before: attendanceLog,
        after: updatedLog,
      });

      return { created: false, log: updatedLog };
    });
  }
}

export const attendanceRepository = new AttendanceRepository();
