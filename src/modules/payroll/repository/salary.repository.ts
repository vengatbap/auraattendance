import { db } from "@/db";
import { salarySettings } from "@/db/schema";
import { eq, and, isNull, lte, or, gte, desc } from "drizzle-orm";
import { Allowance, Deduction } from "../types";

export class SalaryRepository {
  static async getByEmployeeId(organizationId: string, employeeId: string) {
    return await db.query.salarySettings.findFirst({
      where: and(
        eq(salarySettings.organizationId, organizationId),
        eq(salarySettings.employeeId, employeeId),
        eq(salarySettings.status, "ACTIVE"),
        isNull(salarySettings.deletedAt)
      ),
      orderBy: [desc(salarySettings.effectiveFrom)],
    });
  }

  static async listActiveByOrganization(organizationId: string) {
    return await db.query.salarySettings.findMany({
      where: and(
        eq(salarySettings.organizationId, organizationId),
        eq(salarySettings.status, "ACTIVE"),
        isNull(salarySettings.deletedAt)
      ),
      with: {
        employee: true,
      },
    });
  }

  static async listEffectiveForPeriod(
    organizationId: string,
    periodStart: string,
    periodEnd: string
  ) {
    return await db.query.salarySettings.findMany({
      where: and(
        eq(salarySettings.organizationId, organizationId),
        eq(salarySettings.status, "ACTIVE"),
        isNull(salarySettings.deletedAt),
        lte(salarySettings.effectiveFrom, periodEnd),
        or(isNull(salarySettings.effectiveTo), gte(salarySettings.effectiveTo, periodStart))
      ),
    });
  }

  static async getBatchByEmployeeIds(organizationId: string, employeeIds: string[]) {
    if (employeeIds.length === 0) return [];

    const settings = await db.query.salarySettings.findMany({
      where: and(
        eq(salarySettings.organizationId, organizationId),
        eq(salarySettings.status, "ACTIVE"),
        isNull(salarySettings.deletedAt)
      ),
    });

    const idSet = new Set(employeeIds);
    return settings.filter((s) => idSet.has(s.employeeId));
  }

  /**
   * Preserves historical salary revisions by superseding any existing active record
   * inside a single ACID transaction and inserting a new effective-dated record.
   */
  static async upsertSalary(
    organizationId: string,
    employeeId: string,
    data: {
      currency: string;
      payFrequency: string;
      basicSalary: string;
      overtimeRate: string;
      workingDaysPerPeriod: string;
      workingHoursPerDay: string;
      fixedAllowances: Allowance[];
      fixedDeductions: Deduction[];
      effectiveFrom: string;
      effectiveTo?: string | null;
      updatedBy: string;
    }
  ) {
    return await db.transaction(async (tx) => {
      const existing = await tx.query.salarySettings.findFirst({
        where: and(
          eq(salarySettings.organizationId, organizationId),
          eq(salarySettings.employeeId, employeeId),
          eq(salarySettings.status, "ACTIVE"),
          isNull(salarySettings.deletedAt)
        ),
        orderBy: [desc(salarySettings.effectiveFrom)],
      });

      if (existing) {
        // Supersede prior record without overwriting historical payroll references
        await tx
          .update(salarySettings)
          .set({
            status: "SUPERSEDED",
            effectiveTo: existing.effectiveTo || data.effectiveFrom,
            updatedBy: data.updatedBy,
            updatedAt: new Date(),
            version: existing.version + 1,
          })
          .where(
            and(
              eq(salarySettings.id, existing.id),
              eq(salarySettings.organizationId, organizationId)
            )
          );
      }

      return await tx
        .insert(salarySettings)
        .values({
          organizationId,
          employeeId,
          ...data,
          effectiveTo: data.effectiveTo || null,
          status: "ACTIVE",
          createdBy: data.updatedBy,
          updatedBy: data.updatedBy,
        })
        .returning();
    });
  }
}
