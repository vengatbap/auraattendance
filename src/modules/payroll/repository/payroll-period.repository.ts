import { db, type DbClient } from "@/db";
import { payrollPeriods } from "@/db/schema";
import { eq, and, lte, gte, ne, isNull, desc } from "drizzle-orm";
import { PayrollPeriodStatus } from "../types";

export class PayrollPeriodRepository {
  static async create(
    data: {
      organizationId: string;
      name: string;
      periodStart: string;
      periodEnd: string;
      createdBy: string;
    },
    dbClient: DbClient = db
  ) {
    const [period] = await dbClient
      .insert(payrollPeriods)
      .values({
        organizationId: data.organizationId,
        name: data.name,
        periodStart: data.periodStart,
        periodEnd: data.periodEnd,
        createdBy: data.createdBy,
        status: "DRAFT",
      })
      .returning();
    return period;
  }

  static async findById(id: string, organizationId: string, dbClient: DbClient = db) {
    return await dbClient.query.payrollPeriods.findFirst({
      where: and(
        eq(payrollPeriods.id, id),
        eq(payrollPeriods.organizationId, organizationId),
        isNull(payrollPeriods.deletedAt)
      ),
    });
  }

  static async findOverlapping(organizationId: string, periodStart: string, periodEnd: string) {
    return await db
      .select()
      .from(payrollPeriods)
      .where(
        and(
          eq(payrollPeriods.organizationId, organizationId),
          isNull(payrollPeriods.deletedAt),
          ne(payrollPeriods.status, "CANCELLED"),
          lte(payrollPeriods.periodStart, periodEnd),
          gte(payrollPeriods.periodEnd, periodStart)
        )
      )
      .limit(1);
  }

  static async listWithRuns(organizationId: string) {
    return await db.query.payrollPeriods.findMany({
      where: and(
        eq(payrollPeriods.organizationId, organizationId),
        isNull(payrollPeriods.deletedAt)
      ),
      orderBy: [desc(payrollPeriods.periodStart)],
      with: {
        runs: true,
      },
    });
  }

  static async updateStatus(
    id: string,
    organizationId: string,
    version: number,
    status: PayrollPeriodStatus,
    updatedBy: string,
    dbClient: DbClient = db
  ) {
    const updates: Partial<typeof payrollPeriods.$inferInsert> = {
      status,
      updatedBy,
      version: version + 1,
      updatedAt: new Date(),
    };

    if (status === "CALCULATING") updates.calculatedAt = new Date();
    if (status === "APPROVED") updates.approvedAt = new Date();
    if (status === "PAID") updates.paidAt = new Date();
    if (status === "LOCKED") updates.lockedAt = new Date();

    const [updated] = await dbClient
      .update(payrollPeriods)
      .set(updates)
      .where(
        and(
          eq(payrollPeriods.id, id),
          eq(payrollPeriods.organizationId, organizationId),
          eq(payrollPeriods.version, version)
        )
      )
      .returning();

    return updated;
  }
}
