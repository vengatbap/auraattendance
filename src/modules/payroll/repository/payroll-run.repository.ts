import { db, type DbClient } from "@/db";
import { payrollRuns } from "@/db/schema";
import { eq, and, isNull, desc } from "drizzle-orm";
import { PayrollRunStatus } from "../types";

export class PayrollRunRepository {
  static async create(
    data: {
      organizationId: string;
      payrollPeriodId: string;
      createdBy: string;
    },
    dbClient: DbClient = db
  ) {
    const [run] = await dbClient
      .insert(payrollRuns)
      .values({
        organizationId: data.organizationId,
        payrollPeriodId: data.payrollPeriodId,
        createdBy: data.createdBy,
        status: "DRAFT",
      })
      .returning();
    return run;
  }

  static async findById(id: string, organizationId: string, dbClient: DbClient = db) {
    return await dbClient.query.payrollRuns.findFirst({
      where: and(
        eq(payrollRuns.id, id),
        eq(payrollRuns.organizationId, organizationId),
        isNull(payrollRuns.deletedAt)
      ),
    });
  }

  static async findByIdWithPeriod(id: string, organizationId: string) {
    return await db.query.payrollRuns.findFirst({
      where: and(
        eq(payrollRuns.id, id),
        eq(payrollRuns.organizationId, organizationId),
        isNull(payrollRuns.deletedAt)
      ),
      with: {
        period: true,
      },
    });
  }

  static async findByPeriodId(periodId: string, organizationId: string) {
    return await db.query.payrollRuns.findFirst({
      where: and(
        eq(payrollRuns.payrollPeriodId, periodId),
        eq(payrollRuns.organizationId, organizationId),
        isNull(payrollRuns.deletedAt)
      ),
      orderBy: [desc(payrollRuns.createdAt)],
    });
  }

  static async findLatest(organizationId: string) {
    return await db.query.payrollRuns.findFirst({
      where: and(
        eq(payrollRuns.organizationId, organizationId),
        isNull(payrollRuns.deletedAt)
      ),
      orderBy: [desc(payrollRuns.createdAt)],
      with: {
        period: true,
      },
    });
  }

  static async updateTotals(
    id: string,
    organizationId: string,
    data: {
      employeeCount: number;
      grossTotal: string;
      deductionTotal: string;
      netTotal: string;
      updatedBy: string;
    },
    dbClient: DbClient = db
  ) {
    const [updated] = await dbClient
      .update(payrollRuns)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(payrollRuns.id, id),
          eq(payrollRuns.organizationId, organizationId)
        )
      )
      .returning();
    return updated;
  }

  static async updateStatus(
    id: string,
    organizationId: string,
    version: number,
    status: PayrollRunStatus,
    updatedBy: string,
    dbClient: DbClient = db
  ) {
    const updates: Partial<typeof payrollRuns.$inferInsert> = {
      status,
      updatedBy,
      version: version + 1,
      updatedAt: new Date(),
    };

    if (status === "CALCULATING") updates.calculatedAt = new Date();
    if (status === "APPROVED") updates.approvedAt = new Date();
    if (status === "PAID") updates.paidAt = new Date();

    const [updated] = await dbClient
      .update(payrollRuns)
      .set(updates)
      .where(
        and(
          eq(payrollRuns.id, id),
          eq(payrollRuns.organizationId, organizationId),
          eq(payrollRuns.version, version)
        )
      )
      .returning();

    return updated;
  }
}
