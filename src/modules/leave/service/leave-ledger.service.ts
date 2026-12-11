import { db } from "@/db";
import { employees, leaveBalances, leaveTransactions, leaveTypes } from "@/db/schema";
import { and, desc, eq, isNull } from "drizzle-orm";
import { AppError } from "@/lib/errors";
import { AuditService } from "@/modules/audit/service/audit.service";

/**
 * Computes billable working leave days between two ISO dates (inclusive),
 * excluding organization weekend days (0=Sun..6=Sat) and public holiday ISO dates.
 */
export function calculateWorkingLeaveDays(params: {
  startDate: string;
  endDate: string;
  weekendDays?: number[];
  holidayDates?: string[];
  isHalfDay?: boolean;
}): number {
  const start = new Date(`${params.startDate}T00:00:00Z`);
  const end = new Date(`${params.endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    throw new AppError("Invalid leave date range", 400, "INVALID_DATE_RANGE");
  }

  const weekends = new Set(params.weekendDays ?? [5, 6]);
  const holidays = new Set(params.holidayDates ?? []);

  let count = 0;
  const cursor = new Date(start);
  while (cursor <= end) {
    const iso = cursor.toISOString().split("T")[0];
    const dow = cursor.getUTCDay();
    if (!weekends.has(dow) && !holidays.has(iso)) {
      count += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  if (params.isHalfDay) {
    if (params.startDate !== params.endDate) {
      throw new AppError("Half-day leave must be on a single date", 400, "INVALID_HALF_DAY");
    }
    return count > 0 ? 0.5 : 0;
  }

  return count;
}

export class LeaveLedgerService {
  static async listLedger(params: {
    organizationId: string;
    employeeId?: string;
    year?: number;
    limit?: number;
  }) {
    const conditions = [eq(leaveTransactions.organizationId, params.organizationId)];
    if (params.employeeId) conditions.push(eq(leaveTransactions.employeeId, params.employeeId));
    if (params.year) conditions.push(eq(leaveTransactions.year, params.year));

    return db
      .select({
        transaction: leaveTransactions,
        employee: { id: employees.id, name: employees.name, employeeCode: employees.employeeCode },
        leaveType: { id: leaveTypes.id, code: leaveTypes.code, name: leaveTypes.name },
      })
      .from(leaveTransactions)
      .innerJoin(employees, eq(leaveTransactions.employeeId, employees.id))
      .innerJoin(leaveTypes, eq(leaveTransactions.leaveTypeId, leaveTypes.id))
      .where(and(...conditions))
      .orderBy(desc(leaveTransactions.createdAt))
      .limit(params.limit ?? 100);
  }

  /**
   * Verifies ledger integrity: reconstructs net balance delta from immutable leave_transactions.
   */
  static async reconstructFromLedger(
    organizationId: string,
    employeeId: string,
    leaveTypeId: string,
    year: number
  ) {
    const rows = await db
      .select()
      .from(leaveTransactions)
      .where(
        and(
          eq(leaveTransactions.organizationId, organizationId),
          eq(leaveTransactions.employeeId, employeeId),
          eq(leaveTransactions.leaveTypeId, leaveTypeId),
          eq(leaveTransactions.year, year)
        )
      )
      .orderBy(leaveTransactions.createdAt);

    let netDelta = 0;
    for (const r of rows) {
      netDelta += Number(r.daysDelta || 0);
    }

    return {
      transactionCount: rows.length,
      reconstructedNetDays: Number(netDelta.toFixed(2)),
      transactions: rows,
    };
  }

  /**
   * Atomically adjusts an employee's leave balance (ALLOCATION, CARRY_FORWARD, ADJUSTMENT, ENCASHMENT)
   * and writes an immutable leave_transactions ledger row + compliance audit entry.
   */
  static async adjustBalance(params: {
    organizationId: string;
    employeeId: string;
    leaveTypeId: string;
    year: number;
    transactionType: "ALLOCATION" | "CARRY_FORWARD" | "ADJUSTMENT" | "ENCASHMENT";
    daysDelta: number;
    reason: string;
    performedBy: string;
  }) {
    if (!Number.isFinite(params.daysDelta) || params.daysDelta === 0) {
      throw new AppError("daysDelta must be a non-zero number", 400, "INVALID_DELTA");
    }

    const result = await db.transaction(async (tx) => {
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
      if (!emp) throw new AppError("Employee not found in organization", 404, "EMPLOYEE_NOT_FOUND");

      const [lt] = await tx
        .select()
        .from(leaveTypes)
        .where(
          and(
            eq(leaveTypes.id, params.leaveTypeId),
            eq(leaveTypes.organizationId, params.organizationId),
            isNull(leaveTypes.deletedAt)
          )
        )
        .limit(1);
      if (!lt) throw new AppError("Leave type not found", 404, "LEAVE_TYPE_NOT_FOUND");

      const [existing] = await tx
        .select()
        .from(leaveBalances)
        .where(
          and(
            eq(leaveBalances.organizationId, params.organizationId),
            eq(leaveBalances.employeeId, params.employeeId),
            eq(leaveBalances.leaveTypeId, params.leaveTypeId),
            eq(leaveBalances.year, params.year)
          )
        )
        .limit(1);

      let updatedBalance;
      if (!existing) {
        const initialAllocated =
          params.transactionType === "CARRY_FORWARD" ? 0 : Math.max(0, params.daysDelta);
        const initialCarry =
          params.transactionType === "CARRY_FORWARD" ? Math.max(0, params.daysDelta) : 0;

        [updatedBalance] = await tx
          .insert(leaveBalances)
          .values({
            organizationId: params.organizationId,
            employeeId: params.employeeId,
            leaveTypeId: params.leaveTypeId,
            year: params.year,
            allocatedDays: initialAllocated,
            carriedForwardDays: initialCarry,
            usedDays: 0,
            pendingDays: 0,
            createdBy: params.performedBy,
            updatedBy: params.performedBy,
          })
          .returning();
      } else {
        const nextAllocated =
          params.transactionType === "CARRY_FORWARD"
            ? existing.allocatedDays
            : params.transactionType === "ENCASHMENT"
            ? existing.allocatedDays - Math.abs(params.daysDelta)
            : existing.allocatedDays + params.daysDelta;

        const nextCarry =
          params.transactionType === "CARRY_FORWARD"
            ? existing.carriedForwardDays + params.daysDelta
            : existing.carriedForwardDays;

        if (nextAllocated < 0 || nextCarry < 0) {
          throw new AppError("Balance adjustment cannot result in negative allocation", 400, "NEGATIVE_BALANCE");
        }

        [updatedBalance] = await tx
          .update(leaveBalances)
          .set({
            allocatedDays: nextAllocated,
            carriedForwardDays: nextCarry,
            updatedBy: params.performedBy,
            updatedAt: new Date(),
            version: existing.version + 1,
          })
          .where(
            and(
              eq(leaveBalances.id, existing.id),
              eq(leaveBalances.organizationId, params.organizationId),
              eq(leaveBalances.version, existing.version)
            )
          )
          .returning();

        if (!updatedBalance) {
          throw new AppError("Concurrent balance modification detected", 409, "CONCURRENCY_CONFLICT");
        }
      }

      const effectiveDelta =
        params.transactionType === "ENCASHMENT" ? -Math.abs(params.daysDelta) : params.daysDelta;

      const [ledgerEntry] = await tx
        .insert(leaveTransactions)
        .values({
          organizationId: params.organizationId,
          employeeId: params.employeeId,
          leaveTypeId: params.leaveTypeId,
          year: params.year,
          transactionType: params.transactionType,
          daysDelta: effectiveDelta.toFixed(2),
          balanceSnapshot: {
            allocatedDays: updatedBalance.allocatedDays,
            carriedForwardDays: updatedBalance.carriedForwardDays,
            usedDays: updatedBalance.usedDays,
            pendingDays: updatedBalance.pendingDays,
          },
          reason: params.reason,
          performedBy: params.performedBy,
        })
        .returning();

      return { balance: updatedBalance, ledgerEntry };
    });

    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.performedBy,
      action: `LEAVE_BALANCE_${params.transactionType}`,
      entity: "leave_balances",
      entityId: result.balance.id,
      details: {
        employeeId: params.employeeId,
        leaveTypeId: params.leaveTypeId,
        year: params.year,
        daysDelta: params.daysDelta,
        reason: params.reason,
      },
    });

    return result;
  }
}
