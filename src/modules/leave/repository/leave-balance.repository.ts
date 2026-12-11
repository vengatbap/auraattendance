import { db, type DbClient } from "@/db";
import { leaveBalances, leaveTypes, employees, leaveTransactions } from "@/db/schema";
import { eq, and, isNull } from "drizzle-orm";
import { LeaveBalance, NewLeaveBalance } from "../types";

export class LeaveBalanceRepository {
  static async create(data: NewLeaveBalance, dbClient: DbClient = db): Promise<LeaveBalance> {
    const [result] = await dbClient.insert(leaveBalances).values(data).returning();
    return result;
  }

  static async findByEmployeeAndType(
    organizationId: string,
    employeeId: string,
    leaveTypeId: string,
    year: number,
    dbClient: DbClient = db
  ): Promise<LeaveBalance | null> {
    const [result] = await dbClient
      .select()
      .from(leaveBalances)
      .where(
        and(
          eq(leaveBalances.organizationId, organizationId),
          eq(leaveBalances.employeeId, employeeId),
          eq(leaveBalances.leaveTypeId, leaveTypeId),
          eq(leaveBalances.year, year),
          isNull(leaveBalances.deletedAt)
        )
      )
      .limit(1);
    return result || null;
  }

  static async listByEmployee(organizationId: string, employeeId: string, year: number) {
    return db
      .select({
        balance: leaveBalances,
        type: leaveTypes,
      })
      .from(leaveBalances)
      .innerJoin(leaveTypes, eq(leaveBalances.leaveTypeId, leaveTypes.id))
      .where(
        and(
          eq(leaveBalances.organizationId, organizationId),
          eq(leaveBalances.employeeId, employeeId),
          eq(leaveBalances.year, year),
          isNull(leaveBalances.deletedAt)
        )
      );
  }

  static async listAll(organizationId: string, year: number) {
    return db
      .select({
        balance: leaveBalances,
        type: leaveTypes,
        employee: employees,
      })
      .from(leaveBalances)
      .innerJoin(leaveTypes, eq(leaveBalances.leaveTypeId, leaveTypes.id))
      .innerJoin(employees, eq(leaveBalances.employeeId, employees.id))
      .where(
        and(
          eq(leaveBalances.organizationId, organizationId),
          eq(leaveBalances.year, year),
          isNull(leaveBalances.deletedAt),
          eq(employees.organizationId, organizationId)
        )
      );
  }

  /**
   * Transactional update of a leave balance with organization scoping and optimistic version check.
   */
  static async updateBalance(
    dbClient: DbClient,
    id: string,
    organizationId: string,
    expectedVersion: number,
    updates: Partial<NewLeaveBalance>
  ): Promise<LeaveBalance | null> {
    const [result] = await dbClient
      .update(leaveBalances)
      .set({
        ...updates,
        version: expectedVersion + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(leaveBalances.id, id),
          eq(leaveBalances.organizationId, organizationId),
          eq(leaveBalances.version, expectedVersion)
        )
      )
      .returning();

    return result || null;
  }

  static async recordTransaction(
    dbClient: DbClient,
    data: {
      organizationId: string;
      employeeId: string;
      leaveTypeId: string;
      leaveRequestId?: string | null;
      year: number;
      transactionType:
        | "ALLOCATION"
        | "PENDING_RESERVE"
        | "APPROVAL_DEBIT"
        | "REJECTION_RELEASE"
        | "CANCELLATION_REFUND"
        | "ADJUSTMENT";
      daysDelta: number;
      balanceSnapshot: Record<string, unknown>;
      reason?: string | null;
      performedBy?: string | null;
    }
  ) {
    await dbClient.insert(leaveTransactions).values({
      organizationId: data.organizationId,
      employeeId: data.employeeId,
      leaveTypeId: data.leaveTypeId,
      leaveRequestId: data.leaveRequestId ?? null,
      year: data.year,
      transactionType: data.transactionType,
      daysDelta: data.daysDelta.toFixed(2),
      balanceSnapshot: data.balanceSnapshot,
      reason: data.reason ?? null,
      performedBy: data.performedBy ?? null,
    });
  }
}
