import { db } from "@/db";
import { employees, faceProfiles, attendanceCredentials } from "@/db/schema";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import type { EmployeeEntity } from "../types";
import type { CreateEmployeeInput, UpdateEmployeeInput } from "../validator/employee.validator";
import { ConflictError, NotFoundError } from "@/lib/errors";

export class EmployeeRepository {
  async create(organizationId: string, input: CreateEmployeeInput): Promise<EmployeeEntity> {
    const resolvedStatus = input.status ?? (input.isActive === false ? "inactive" : "active");
    const resolvedIsActive = resolvedStatus === "active";

    const [inserted] = await db
      .insert(employees)
      .values({
        organizationId,
        employeeCode: input.employeeCode,
        governmentId: input.governmentId,
        name: input.name,
        siteId: input.siteId || null,
        departmentId: input.departmentId || null,
        designation: input.designation || null,
        phone: input.phone || null,
        email: input.email || null,
        status: resolvedStatus,
        isActive: resolvedIsActive,
        enrollmentPhoto: input.enrollmentPhoto || null,
      })
      .returning();
    return inserted as unknown as EmployeeEntity;
  }

  async findById(
    id: string,
    organizationId: string
  ): Promise<(EmployeeEntity & { isFaceEnrolled?: boolean; hasPin?: boolean }) | null> {
    const records = await db
      .select({
        employee: employees,
        hasFaceProfile: sql<boolean>`EXISTS (
          SELECT 1 FROM ${faceProfiles}
          WHERE ${faceProfiles.employeeId} = ${employees.id}
            AND ${faceProfiles.organizationId} = ${organizationId}
            AND ${faceProfiles.isActive} = true
            AND ${faceProfiles.deletedAt} IS NULL
        )`,
        hasPin: sql<boolean>`EXISTS (
          SELECT 1 FROM ${attendanceCredentials}
          WHERE ${attendanceCredentials.employeeId} = ${employees.id}
            AND ${attendanceCredentials.organizationId} = ${organizationId}
            AND ${attendanceCredentials.pinHash} IS NOT NULL
            AND ${attendanceCredentials.enabled} = true
        )`,
      })
      .from(employees)
      .where(
        and(
          eq(employees.id, id),
          eq(employees.organizationId, organizationId),
          isNull(employees.deletedAt)
        )
      )
      .limit(1);

    if (!records.length) return null;

    return {
      ...(records[0].employee as unknown as EmployeeEntity),
      isFaceEnrolled: Boolean(records[0].hasFaceProfile),
      hasPin: Boolean(records[0].hasPin),
    };
  }

  async list(
    organizationId: string
  ): Promise<(EmployeeEntity & { isFaceEnrolled?: boolean; hasPin?: boolean })[]> {
    const records = await db
      .select({
        employee: employees,
        hasFaceProfile: sql<boolean>`EXISTS (
          SELECT 1 FROM ${faceProfiles}
          WHERE ${faceProfiles.employeeId} = ${employees.id}
            AND ${faceProfiles.organizationId} = ${organizationId}
            AND ${faceProfiles.isActive} = true
            AND ${faceProfiles.deletedAt} IS NULL
        )`,
        hasPin: sql<boolean>`EXISTS (
          SELECT 1 FROM ${attendanceCredentials}
          WHERE ${attendanceCredentials.employeeId} = ${employees.id}
            AND ${attendanceCredentials.organizationId} = ${organizationId}
            AND ${attendanceCredentials.pinHash} IS NOT NULL
            AND ${attendanceCredentials.enabled} = true
        )`,
      })
      .from(employees)
      .where(
        and(
          eq(employees.organizationId, organizationId),
          isNull(employees.deletedAt)
        )
      );

    return records.map((r) => ({
      ...(r.employee as unknown as EmployeeEntity),
      isFaceEnrolled: Boolean(r.hasFaceProfile),
      hasPin: Boolean(r.hasPin),
    }));
  }

  async listActive(organizationId: string): Promise<EmployeeEntity[]> {
    const records = await db
      .select()
      .from(employees)
      .where(
        and(
          eq(employees.organizationId, organizationId),
          eq(employees.status, "active"),
          eq(employees.isActive, true),
          isNull(employees.deletedAt)
        )
      );
    return records as unknown as EmployeeEntity[];
  }

  async findDuplicate(
    organizationId: string,
    employeeCode: string,
    governmentId: string,
    email?: string | null
  ): Promise<EmployeeEntity | null> {
    const conditions = [
      and(eq(employees.employeeCode, employeeCode), eq(employees.organizationId, organizationId)),
      and(eq(employees.governmentId, governmentId), eq(employees.organizationId, organizationId)),
    ];

    if (email) {
      conditions.push(and(eq(employees.email, email), eq(employees.organizationId, organizationId)));
    }

    const [existing] = await db
      .select()
      .from(employees)
      .where(and(or(...conditions), isNull(employees.deletedAt)))
      .limit(1);

    return (existing as unknown as EmployeeEntity) || null;
  }

  async update(
    id: string,
    organizationId: string,
    input: UpdateEmployeeInput
  ): Promise<EmployeeEntity> {
    const current = await this.findById(id, organizationId);
    if (!current) throw new NotFoundError("Employee not found");
    const currentVersion = current.version ?? 1;

    // Keep status and isActive strictly synchronized so disabling blocks punching & payroll
    const normalizedUpdates: Record<string, unknown> = { ...input };
    if (input.status !== undefined && input.isActive === undefined) {
      normalizedUpdates.isActive = input.status === "active";
    } else if (input.isActive !== undefined && input.status === undefined) {
      normalizedUpdates.status = input.isActive ? "active" : "inactive";
    } else if (input.status !== undefined && input.isActive !== undefined) {
      normalizedUpdates.isActive = input.status === "active" && input.isActive;
    }

    const [updated] = await db
      .update(employees)
      .set({
        ...normalizedUpdates,
        version: currentVersion + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(employees.id, id),
          eq(employees.organizationId, organizationId),
          eq(employees.version, currentVersion),
          isNull(employees.deletedAt)
        )
      )
      .returning();

    if (!updated) {
      throw new ConflictError("Concurrent modification detected. Please reload and try again.");
    }
    return updated as unknown as EmployeeEntity;
  }

  /**
   * Soft-deletes employee and immediately revokes biometric templates & PIN credentials
   * inside a single ACID transaction so offboarded staff exit the live matching pool.
   */
  async delete(id: string, organizationId: string): Promise<void> {
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(employees)
        .set({
          deletedAt: now,
          status: "inactive",
          isActive: false,
          updatedAt: now,
        })
        .where(
          and(
            eq(employees.id, id),
            eq(employees.organizationId, organizationId)
          )
        );

      await tx
        .update(faceProfiles)
        .set({
          isActive: false,
          deletedAt: now,
        })
        .where(
          and(
            eq(faceProfiles.employeeId, id),
            eq(faceProfiles.organizationId, organizationId)
          )
        );

      await tx
        .update(attendanceCredentials)
        .set({
          enabled: false,
          updatedAt: now,
        })
        .where(
          and(
            eq(attendanceCredentials.employeeId, id),
            eq(attendanceCredentials.organizationId, organizationId)
          )
        );
    });
  }

  async count(organizationId: string): Promise<number> {
    const [result] = await db
      .select({ count: sql<number>`count(*)` })
      .from(employees)
      .where(
        and(
          eq(employees.organizationId, organizationId),
          isNull(employees.deletedAt)
        )
      );
    return Number(result?.count || 0);
  }
}

export const employeeRepository = new EmployeeRepository();
