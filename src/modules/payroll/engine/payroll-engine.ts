import { db } from "@/db";
import { SalaryRepository } from "../repository/salary.repository";
import { PayrollRunRepository } from "../repository/payroll-run.repository";
import { PayrollPeriodRepository } from "../repository/payroll-period.repository";
import { PayrollItemRepository } from "../repository/payroll-item.repository";
import { MoneyService } from "../services/money.service";
import { AttendanceSummaryService } from "@/modules/attendance-engine";
import { LeaveService } from "@/modules/leave/service/leave.service";
import { employeeRepository } from "@/modules/employees/repository/employee.repository";
import { AuditService } from "@/modules/audit/service/audit.service";
import { AppError } from "@/lib/errors";
import { PayrollCalculationContext, Allowance, Deduction } from "../types";

export class PayrollEngine {
  /**
   * Calculates or recalculates a payroll run (allowed in DRAFT, CALCULATING, or REVIEW).
   * Enforces active employees, effective-dated salaries, single-currency integrity,
   * currency-aware BigInt arithmetic (including 3-decimal GCC BHD/KWD/OMR),
   * exact Gross - Deductions = Net accounting identity, ACID transaction safety,
   * optimistic locking verification, and compliance audit logging.
   */
  static async calculateRun(organizationId: string, runId: string, userId: string) {
    const run = await PayrollRunRepository.findById(runId, organizationId);
    if (!run) throw new AppError("Payroll run not found.", 404, "RUN_NOT_FOUND");
    if (run.status !== "DRAFT" && run.status !== "CALCULATING" && run.status !== "REVIEW") {
      throw new AppError(
        "Can only calculate DRAFT, CALCULATING, or REVIEW runs.",
        400,
        "INVALID_RUN_STATE"
      );
    }

    const period = await PayrollPeriodRepository.findById(run.payrollPeriodId, organizationId);
    if (!period) throw new AppError("Payroll period not found.", 404, "PERIOD_NOT_FOUND");

    const calculatingRun = await PayrollRunRepository.updateStatus(
      runId,
      organizationId,
      run.version,
      "CALCULATING",
      userId
    );
    if (!calculatingRun) {
      throw new AppError("Payroll run was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
    }

    try {
      const periodStartStr = period.periodStart;
      const periodEndStr = period.periodEnd;
      const periodStartDate = new Date(`${periodStartStr}T00:00:00Z`);
      const periodEndDate = new Date(`${periodEndStr}T00:00:00Z`);

      // 1. Fetch active salaries effective for this period and active non-deleted employees
      const [effectiveSalaries, activeEmployees] = await Promise.all([
        SalaryRepository.listEffectiveForPeriod(organizationId, periodStartStr, periodEndStr),
        employeeRepository.listActive(organizationId),
      ]);

      if (effectiveSalaries.length === 0) {
        throw new AppError("No active salary configurations found.", 400, "NO_EMPLOYEES");
      }

      const activeEmployeeMap = new Map(activeEmployees.map((e) => [e.id, e]));
      const salaries = effectiveSalaries.filter((s) => activeEmployeeMap.has(s.employeeId));

      if (salaries.length === 0) {
        throw new AppError(
          "No active employees with effective salary configurations found for this period.",
          400,
          "NO_EMPLOYEES"
        );
      }

      // Guard against mixed-currency run total corruption
      const distinctCurrencies = new Set(salaries.map((s) => (s.currency || "USD").toUpperCase()));
      if (distinctCurrencies.size > 1) {
        throw new AppError(
          `Mixed currencies (${Array.from(distinctCurrencies).join(", ")}) in a single payroll run are not supported.`,
          400,
          "MIXED_CURRENCY_NOT_SUPPORTED"
        );
      }
      const runCurrency = (salaries[0].currency || "USD").toUpperCase();

      // 2. Fetch attendance and leave summaries ONCE for the entire eligible workforce (eliminates O(N/50) full scans)
      const employeeIds = salaries.map((s) => s.employeeId);
      const [attendanceSummaries, leaveSummaries] = await Promise.all([
        AttendanceSummaryService.getBatchAttendancePayrollSummaries(
          organizationId,
          employeeIds,
          periodStartStr,
          periodEndStr
        ),
        LeaveService.getBatchPayrollSummaries(
          organizationId,
          employeeIds,
          periodStartDate,
          periodEndDate
        ),
      ]);

      const contexts: PayrollCalculationContext[] = salaries.map((salary) => {
        const emp = activeEmployeeMap.get(salary.employeeId);
        const attendance = attendanceSummaries[salary.employeeId] ?? {
          employeeId: salary.employeeId,
          periodStart: periodStartDate,
          periodEnd: periodEndDate,
          scheduledDays: 0,
          presentDays: 0,
          absentDays: 0,
          overtimeHours: 0,
          missingCheckoutDays: 0,
          attendanceWarningDays: 0,
        };
        const leave = leaveSummaries[salary.employeeId] ?? {
          employeeId: salary.employeeId,
          periodStart: periodStartDate,
          periodEnd: periodEndDate,
          paidLeaveDays: 0,
          unpaidLeaveDays: 0,
          approvedLeaveDays: 0,
        };

        const zero = MoneyService.zero(runCurrency);
        const ctx: PayrollCalculationContext = {
          organizationId,
          employeeId: salary.employeeId,
          employee: emp
            ? {
                id: emp.id,
                name: emp.name,
                employeeCode: emp.employeeCode,
                department: emp.departmentId ?? null,
                designation: emp.designation ?? null,
              }
            : undefined,
          periodStart: periodStartDate,
          periodEnd: periodEndDate,
          salary: {
            id: salary.id,
            currency: runCurrency,
            payFrequency: salary.payFrequency,
            basicSalary: MoneyService.normalize(salary.basicSalary, runCurrency),
            overtimeRate: MoneyService.normalize(salary.overtimeRate, runCurrency),
            workingDaysPerPeriod: salary.workingDaysPerPeriod,
            workingHoursPerDay: salary.workingHoursPerDay,
            fixedAllowances: (salary.fixedAllowances as unknown as Allowance[]) || [],
            fixedDeductions: (salary.fixedDeductions as unknown as Deduction[]) || [],
          },
          attendance,
          leave,
          overtimeHours: attendance.overtimeHours.toString(),
          overtimeAmount: zero,
          allowanceAmount: zero,
          deductionAmount: zero,
          unpaidAbsenceAmount: zero,
          grossPay: zero,
          netPay: zero,
          calculationSnapshot: {} as PayrollCalculationContext["calculationSnapshot"],
        };

        this.executeCalculationPipeline(ctx);
        return ctx;
      });

      const itemsToInsert = contexts.map((ctx) => ({
        organizationId,
        payrollRunId: runId,
        employeeId: ctx.employeeId,
        salarySettingId: ctx.salary.id,
        basicSalary: ctx.salary.basicSalary,
        presentDays: ctx.attendance.presentDays.toString(),
        paidLeaveDays: ctx.leave.paidLeaveDays.toString(),
        unpaidLeaveDays: ctx.leave.unpaidLeaveDays.toString(),
        absentDays: ctx.attendance.absentDays.toString(),
        overtimeHours: ctx.overtimeHours,
        overtimeAmount: ctx.overtimeAmount,
        allowanceAmount: ctx.allowanceAmount,
        deductionAmount: ctx.deductionAmount,
        unpaidAbsenceAmount: ctx.unpaidAbsenceAmount,
        grossPay: ctx.grossPay,
        netPay: ctx.netPay,
        calculationSnapshot: ctx.calculationSnapshot,
        createdBy: userId,
      }));

      let totalGross = MoneyService.zero(runCurrency);
      let totalDeductions = MoneyService.zero(runCurrency);
      let totalNet = MoneyService.zero(runCurrency);

      for (const ctx of contexts) {
        totalGross = MoneyService.add(totalGross, ctx.grossPay, runCurrency);
        totalDeductions = MoneyService.add(totalDeductions, ctx.deductionAmount, runCurrency);
        totalDeductions = MoneyService.add(totalDeductions, ctx.unpaidAbsenceAmount, runCurrency);
        totalNet = MoneyService.add(totalNet, ctx.netPay, runCurrency);
      }

      // Persist items, totals, and REVIEW transition atomically inside a single DB transaction
      const finalizedRun = await db.transaction(async (tx) => {
        await PayrollItemRepository.deleteByRunId(organizationId, runId, tx);
        await PayrollItemRepository.insertBatch(organizationId, runId, itemsToInsert, tx);

        await PayrollRunRepository.updateTotals(
          runId,
          organizationId,
          {
            employeeCount: contexts.length,
            grossTotal: totalGross,
            deductionTotal: totalDeductions,
            netTotal: totalNet,
            updatedBy: userId,
          },
          tx
        );

        const updated = await PayrollRunRepository.updateStatus(
          runId,
          organizationId,
          calculatingRun.version,
          "REVIEW",
          userId,
          tx
        );

        if (!updated) {
          throw new AppError("Payroll run was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
        }
        return updated;
      });

      await AuditService.log({
        organizationId,
        userId,
        action: "PAYROLL_RUN_CALCULATED",
        entity: "payroll_runs",
        entityId: runId,
        details: {
          currency: runCurrency,
          employeeCount: contexts.length,
          grossTotal: totalGross,
          deductionTotal: totalDeductions,
          netTotal: totalNet,
        },
      });

      return finalizedRun;
    } catch (error) {
      // Revert CALCULATING run back to DRAFT on failure
      const currentRun = await PayrollRunRepository.findById(runId, organizationId);
      if (currentRun && currentRun.status === "CALCULATING") {
        await PayrollRunRepository.updateStatus(
          runId,
          organizationId,
          currentRun.version,
          "DRAFT",
          userId
        );
      }
      throw error;
    }
  }

  /**
   * Authoritative per-employee payroll calculation pipeline.
   * Accounting identity preserved everywhere:
   *   grossPay        = basicSalary + allowanceAmount + overtimeAmount
   *   totalDeductions = deductionAmount + unpaidAbsenceAmount
   *   netPay          = max(0, grossPay - totalDeductions)
   */
  static executeCalculationPipeline(ctx: PayrollCalculationContext) {
    const currency = ctx.salary.currency;
    const zero = MoneyService.zero(currency);

    // 1. Unpaid days covers both unexcused absences (net of paid leave) AND approved unpaid leave
    const unexcusedAbsentDays = Math.max(0, ctx.attendance.absentDays - ctx.leave.paidLeaveDays);
    const unpaidDays = Math.max(unexcusedAbsentDays, ctx.leave.unpaidLeaveDays);

    if (unpaidDays > 0) {
      // Single multiply-divide avoids intermediate daily-rate rounding drift
      ctx.unpaidAbsenceAmount = MoneyService.multiplyDivide(
        ctx.salary.basicSalary,
        unpaidDays,
        ctx.salary.workingDaysPerPeriod,
        currency
      );
    } else {
      ctx.unpaidAbsenceAmount = zero;
    }

    // 2. Overtime
    if (
      Number(ctx.overtimeHours) > 0 &&
      MoneyService.isGreaterThanZero(ctx.salary.overtimeRate, currency)
    ) {
      ctx.overtimeAmount = MoneyService.multiply(
        ctx.salary.overtimeRate,
        ctx.overtimeHours,
        currency
      );
    } else {
      ctx.overtimeAmount = zero;
    }

    // 3. Fixed Allowances
    let totalAllowances = zero;
    for (const allowance of ctx.salary.fixedAllowances) {
      totalAllowances = MoneyService.add(totalAllowances, allowance.amount, currency);
    }
    ctx.allowanceAmount = totalAllowances;

    // 4. Fixed Deductions
    let totalFixedDeductions = zero;
    for (const deduction of ctx.salary.fixedDeductions) {
      totalFixedDeductions = MoneyService.add(totalFixedDeductions, deduction.amount, currency);
    }
    ctx.deductionAmount = totalFixedDeductions;

    // 5. Gross Pay = Basic + Allowances + Overtime (unpaid absences are accounted in Deductions)
    let gross = MoneyService.add(ctx.salary.basicSalary, ctx.allowanceAmount, currency);
    gross = MoneyService.add(gross, ctx.overtimeAmount, currency);
    if (gross.startsWith("-")) gross = zero;
    ctx.grossPay = gross;

    // 6. Total Deductions = Fixed Deductions + Unpaid Absence Deductions
    const totalDeductions = MoneyService.add(
      ctx.deductionAmount,
      ctx.unpaidAbsenceAmount,
      currency
    );

    // 7. Net Pay = max(0, Gross - Total Deductions)
    let net = MoneyService.subtract(ctx.grossPay, totalDeductions, currency);
    if (net.startsWith("-")) net = zero;
    ctx.netPay = net;

    // 8. Immutable calculation snapshot
    ctx.calculationSnapshot = {
      employee: ctx.employee,
      salary: ctx.salary,
      attendance: ctx.attendance,
      leave: ctx.leave,
      calculations: {
        basicSalary: ctx.salary.basicSalary,
        presentDays: ctx.attendance.presentDays.toString(),
        paidLeaveDays: ctx.leave.paidLeaveDays.toString(),
        unpaidLeaveDays: ctx.leave.unpaidLeaveDays.toString(),
        absentDays: ctx.attendance.absentDays.toString(),
        overtimeHours: ctx.overtimeHours,
        overtimeAmount: ctx.overtimeAmount,
        allowanceAmount: ctx.allowanceAmount,
        deductionAmount: ctx.deductionAmount,
        unpaidAbsenceAmount: ctx.unpaidAbsenceAmount,
        totalDeductions,
        grossPay: ctx.grossPay,
        netPay: ctx.netPay,
      },
    };
  }
}
