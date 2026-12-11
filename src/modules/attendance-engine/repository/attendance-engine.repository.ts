import { db, type DbClient } from "@/db";
import {
  organizations,
  employees,
  faceProfiles,
  sites,
  attendanceLogs,
  attendanceEvents,
  attendanceCredentials,
} from "@/db/schema";
import { eq, and, isNull, sql, lt, desc, gte, inArray } from "drizzle-orm";
import { decryptEmbedding } from "@/lib/crypto";

export class AttendanceEngineRepository {
  static async findOrganizationById(id: string) {
    const [result] = await db
      .select()
      .from(organizations)
      .where(and(eq(organizations.id, id), isNull(organizations.deletedAt)))
      .limit(1);
    return result ?? null;
  }

  static async findEventByIdempotency(organizationId: string, clientEventId: string) {
    const [result] = await db
      .select()
      .from(attendanceEvents)
      .where(
        and(
          eq(attendanceEvents.organizationId, organizationId),
          eq(attendanceEvents.clientEventId, clientEventId)
        )
      )
      .limit(1);
    return result ?? null;
  }

  /**
   * Returns decrypted biometric embeddings strictly for active, non-deleted employees
   * belonging to the target organization. Offboarded or disabled staff are excluded.
   */
  static async findEmployeeProfiles(organizationId: string) {
    const rows = await db
      .select({
        employeeId: faceProfiles.employeeId,
        embedding: faceProfiles.embedding,
      })
      .from(faceProfiles)
      .innerJoin(employees, eq(faceProfiles.employeeId, employees.id))
      .where(
        and(
          eq(faceProfiles.organizationId, organizationId),
          eq(faceProfiles.isActive, true),
          isNull(faceProfiles.deletedAt),
          eq(employees.organizationId, organizationId),
          eq(employees.status, "active"),
          eq(employees.isActive, true),
          isNull(employees.deletedAt)
        )
      );

    const decoded: Array<{ employeeId: string; embedding: number[] }> = [];
    for (const row of rows) {
      const vec = decryptEmbedding(row.embedding);
      if (vec && vec.length === 128) {
        decoded.push({ employeeId: row.employeeId, embedding: vec });
      }
    }
    return decoded;
  }

  static async findEmployeeById(organizationId: string, employeeId: string) {
    const [result] = await db
      .select()
      .from(employees)
      .where(
        and(
          eq(employees.id, employeeId),
          eq(employees.organizationId, organizationId),
          isNull(employees.deletedAt)
        )
      )
      .limit(1);
    return result ?? null;
  }

  static async findEmployeeByCode(organizationId: string, employeeCode: string) {
    const [result] = await db
      .select()
      .from(employees)
      .where(
        and(
          eq(employees.employeeCode, employeeCode),
          eq(employees.organizationId, organizationId),
          isNull(employees.deletedAt)
        )
      )
      .limit(1);
    return result ?? null;
  }

  static async findActiveSites(organizationId: string) {
    return db
      .select()
      .from(sites)
      .where(
        and(
          eq(sites.organizationId, organizationId),
          eq(sites.status, "active"),
          isNull(sites.deletedAt)
        )
      );
  }

  /**
   * Returns the latest OPEN attendance log (check_out_time IS NULL) for the employee on the given date.
   */
  static async findOpenAttendanceLog(
    organizationId: string,
    employeeId: string,
    dateString: string
  ) {
    const [result] = await db
      .select()
      .from(attendanceLogs)
      .where(
        and(
          eq(attendanceLogs.organizationId, organizationId),
          eq(attendanceLogs.employeeId, employeeId),
          eq(attendanceLogs.date, dateString),
          isNull(attendanceLogs.checkOutTime),
          isNull(attendanceLogs.deletedAt)
        )
      )
      .orderBy(desc(attendanceLogs.checkInTime), desc(attendanceLogs.createdAt))
      .limit(1);
    return result ?? null;
  }

  static async countDayAttendanceLogs(
    organizationId: string,
    employeeId: string,
    dateString: string
  ): Promise<number> {
    const [row] = await db
      .select({ count: sql<number>`count(*)` })
      .from(attendanceLogs)
      .where(
        and(
          eq(attendanceLogs.organizationId, organizationId),
          eq(attendanceLogs.employeeId, employeeId),
          eq(attendanceLogs.date, dateString),
          isNull(attendanceLogs.deletedAt)
        )
      );
    return Number(row?.count ?? 0);
  }

  static async findPendingPreviousDays(
    organizationId: string,
    employeeId: string,
    todayDateString: string
  ) {
    return db
      .select()
      .from(attendanceLogs)
      .where(
        and(
          eq(attendanceLogs.organizationId, organizationId),
          eq(attendanceLogs.employeeId, employeeId),
          isNull(attendanceLogs.checkOutTime),
          isNull(attendanceLogs.deletedAt),
          lt(attendanceLogs.date, todayDateString)
        )
      );
  }

  static async findRecentEvents(
    organizationId: string,
    employeeId: string,
    sinceDate: Date
  ) {
    return db
      .select()
      .from(attendanceEvents)
      .where(
        and(
          eq(attendanceEvents.organizationId, organizationId),
          eq(attendanceEvents.employeeId, employeeId),
          gte(attendanceEvents.receivedAt, sinceDate)
        )
      )
      .orderBy(desc(attendanceEvents.receivedAt))
      .limit(10);
  }

  static async findPinCredential(organizationId: string, employeeId: string) {
    const [credential] = await db
      .select()
      .from(attendanceCredentials)
      .where(
        and(
          eq(attendanceCredentials.organizationId, organizationId),
          eq(attendanceCredentials.employeeId, employeeId)
        )
      )
      .limit(1);
    return credential ?? null;
  }

  static async recordPinSuccess(credentialId: string, organizationId: string) {
    await db
      .update(attendanceCredentials)
      .set({
        failedAttempts: 0,
        lastUsedAt: new Date(),
        lockedUntil: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(attendanceCredentials.id, credentialId),
          eq(attendanceCredentials.organizationId, organizationId)
        )
      );
  }

  /**
   * Atomically increments failed_attempts in SQL to prevent parallel brute-force race bypass.
   */
  static async recordPinFailureAtomic(credentialId: string, organizationId: string) {
    const lockUntil = new Date(Date.now() + 15 * 60 * 1000);
    const [updated] = await db
      .update(attendanceCredentials)
      .set({
        failedAttempts: sql`${attendanceCredentials.failedAttempts} + 1`,
        lockedUntil: sql`CASE WHEN ${attendanceCredentials.failedAttempts} + 1 >= 5 THEN ${lockUntil} ELSE ${attendanceCredentials.lockedUntil} END`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(attendanceCredentials.id, credentialId),
          eq(attendanceCredentials.organizationId, organizationId)
        )
      )
      .returning();
    return updated ?? null;
  }

  static async findLogsInRangeForEmployees(
    organizationId: string,
    employeeIds: string[],
    periodStart: string,
    periodEnd: string
  ) {
    if (employeeIds.length === 0) return [];
    return db
      .select()
      .from(attendanceLogs)
      .where(
        and(
          eq(attendanceLogs.organizationId, organizationId),
          inArray(attendanceLogs.employeeId, employeeIds),
          isNull(attendanceLogs.deletedAt),
          gte(attendanceLogs.date, periodStart),
          lt(attendanceLogs.date, sql`(${periodEnd}::date + interval '1 day')`)
        )
      );
  }

  /**
   * Executes attendance event insert + attendance log insert/update inside a real ACID DB transaction.
   */
  static async persistPunchTransaction<T>(
    eventInsert: typeof attendanceEvents.$inferInsert,
    logOperation?: (tx: DbClient) => Promise<T>
  ) {
    return await db.transaction(async (tx) => {
      const [insertedEvent] = await tx
        .insert(attendanceEvents)
        .values(eventInsert)
        .returning();

      let insertedLog: T | null = null;
      if (logOperation) {
        insertedLog = await logOperation(tx);
      }

      return {
        event: insertedEvent,
        log: insertedLog,
      };
    });
  }

  static async insertAttendanceLog(
    tx: DbClient,
    values: typeof attendanceLogs.$inferInsert
  ) {
    const [inserted] = await tx.insert(attendanceLogs).values(values).returning();
    return inserted;
  }

  static async updateAttendanceLogCheckout(
    tx: DbClient,
    logId: string,
    organizationId: string,
    expectedVersion: number,
    updates: Partial<typeof attendanceLogs.$inferInsert>
  ) {
    const [updated] = await tx
      .update(attendanceLogs)
      .set({
        ...updates,
        punchType: "out",
        updatedAt: new Date(),
        version: expectedVersion + 1,
      })
      .where(
        and(
          eq(attendanceLogs.id, logId),
          eq(attendanceLogs.organizationId, organizationId),
          eq(attendanceLogs.version, expectedVersion)
        )
      )
      .returning();
    return updated ?? null;
  }

  static async persistEventOnly(eventInsert: typeof attendanceEvents.$inferInsert) {
    const [insertedEvent] = await db
      .insert(attendanceEvents)
      .values(eventInsert)
      .returning();
    return insertedEvent;
  }
}
