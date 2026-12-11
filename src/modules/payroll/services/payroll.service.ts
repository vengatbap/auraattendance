import { db } from "@/db";
import { PayrollPeriodRepository } from "../repository/payroll-period.repository";
import { PayrollRunRepository } from "../repository/payroll-run.repository";
import { PayrollItemRepository } from "../repository/payroll-item.repository";
import { PayslipRepository } from "../repository/payslip.repository";
import { AppError } from "@/lib/errors";
import { AuditService } from "@/modules/audit/service/audit.service";
import { PayrollEngine } from "../engine/payroll-engine";
import { MoneyService } from "./money.service";

export class PayrollService {
  static async listPeriods(organizationId: string) {
    return await PayrollPeriodRepository.listWithRuns(organizationId);
  }

  static async getLatestRun(organizationId: string) {
    return await PayrollRunRepository.findLatest(organizationId);
  }

  static async getRunDetails(organizationId: string, runId: string) {
    const [run, items, payslips] = await Promise.all([
      PayrollRunRepository.findByIdWithPeriod(runId, organizationId),
      PayrollItemRepository.findByRunId(organizationId, runId),
      PayslipRepository.findByRunId(organizationId, runId),
    ]);
    return { run, items, payslips };
  }

  static async listPayslips(organizationId: string) {
    return await PayslipRepository.listByOrganization(organizationId);
  }

  static async getEmployeePayslip(organizationId: string, employeeId: string, runId?: string) {
    return await PayslipRepository.findLatestForEmployee(organizationId, employeeId, runId);
  }

  static async createPeriod(
    organizationId: string,
    userId: string,
    data: { name: string; periodStart: string; periodEnd: string }
  ) {
    if (data.periodStart > data.periodEnd) {
      throw new AppError("periodStart must be on or before periodEnd", 400, "INVALID_PERIOD_DATES");
    }

    const overlapping = await PayrollPeriodRepository.findOverlapping(
      organizationId,
      data.periodStart,
      data.periodEnd
    );
    if (overlapping.length > 0) {
      throw new AppError(
        "A payroll period overlapping these dates already exists.",
        409,
        "PERIOD_OVERLAP"
      );
    }

    const period = await PayrollPeriodRepository.create({
      organizationId,
      createdBy: userId,
      ...data,
    });

    await AuditService.log({
      organizationId,
      userId,
      action: "PAYROLL_PERIOD_CREATED",
      entity: "payroll_periods",
      entityId: period.id,
      details: data,
    });
    return period;
  }

  static async createRun(organizationId: string, periodId: string, userId: string) {
    const period = await PayrollPeriodRepository.findById(periodId, organizationId);
    if (!period) throw new AppError("Payroll period not found", 404, "PERIOD_NOT_FOUND");

    const existingRun = await PayrollRunRepository.findByPeriodId(periodId, organizationId);
    if (existingRun && existingRun.status !== "CANCELLED") {
      if (existingRun.status !== "DRAFT") {
        throw new AppError("An active payroll run already exists for this period", 400, "RUN_EXISTS");
      }
      return existingRun;
    }

    const run = await PayrollRunRepository.create({
      organizationId,
      payrollPeriodId: periodId,
      createdBy: userId,
    });

    await AuditService.log({
      organizationId,
      userId,
      action: "PAYROLL_RUN_CREATED",
      entity: "payroll_runs",
      entityId: run.id,
      details: { periodId },
    });
    return run;
  }

  static async calculateRun(organizationId: string, runId: string, userId: string) {
    return await PayrollEngine.calculateRun(organizationId, runId, userId);
  }

  /**
   * Approve a payroll run atomically inside a DB transaction.
   * Enforces Maker-Checker separation (cannot approve a run you created/calculated).
   */
  static async approveRun(organizationId: string, runId: string, userId: string) {
    const updated = await db.transaction(async (tx) => {
      const run = await PayrollRunRepository.findById(runId, organizationId, tx);
      if (!run) throw new AppError("Run not found", 404, "RUN_NOT_FOUND");
      if (run.status !== "REVIEW") {
        throw new AppError("Only REVIEW runs can be approved", 400, "INVALID_STATE");
      }

      if (run.createdBy && run.createdBy === userId) {
        throw new AppError(
          "Maker-checker policy violation: the creator of a payroll run cannot approve it.",
          403,
          "SELF_APPROVAL_FORBIDDEN"
        );
      }

      const updatedRun = await PayrollRunRepository.updateStatus(
        runId,
        organizationId,
        run.version,
        "APPROVED",
        userId,
        tx
      );
      if (!updatedRun) {
        throw new AppError("Payroll run was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
      }

      const period = await PayrollPeriodRepository.findById(run.payrollPeriodId, organizationId, tx);
      if (period && period.status !== "APPROVED") {
        const updatedPeriod = await PayrollPeriodRepository.updateStatus(
          period.id,
          organizationId,
          period.version,
          "APPROVED",
          userId,
          tx
        );
        if (!updatedPeriod) {
          throw new AppError("Payroll period was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
        }
      }

      return updatedRun;
    });

    await AuditService.log({
      organizationId,
      userId,
      action: "PAYROLL_RUN_APPROVED",
      entity: "payroll_runs",
      entityId: runId,
      details: {
        status: "APPROVED",
        employeeCount: updated.employeeCount,
        netTotal: updated.netTotal,
      },
    });
    return updated;
  }

  /**
   * Mark an approved payroll run as PAID atomically inside a DB transaction.
   */
  static async payRun(organizationId: string, runId: string, userId: string) {
    const updated = await db.transaction(async (tx) => {
      const run = await PayrollRunRepository.findById(runId, organizationId, tx);
      if (!run) throw new AppError("Run not found", 404, "RUN_NOT_FOUND");
      if (run.status !== "APPROVED") {
        throw new AppError("Only APPROVED runs can be marked as PAID", 400, "INVALID_STATE");
      }

      const updatedRun = await PayrollRunRepository.updateStatus(
        runId,
        organizationId,
        run.version,
        "PAID",
        userId,
        tx
      );
      if (!updatedRun) {
        throw new AppError("Payroll run was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
      }

      const period = await PayrollPeriodRepository.findById(run.payrollPeriodId, organizationId, tx);
      if (period && period.status !== "PAID") {
        const updatedPeriod = await PayrollPeriodRepository.updateStatus(
          period.id,
          organizationId,
          period.version,
          "PAID",
          userId,
          tx
        );
        if (!updatedPeriod) {
          throw new AppError("Payroll period was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
        }
      }

      return updatedRun;
    });

    await AuditService.log({
      organizationId,
      userId,
      action: "PAYROLL_RUN_PAID",
      entity: "payroll_runs",
      entityId: runId,
      details: {
        status: "PAID",
        netTotal: updated.netTotal,
      },
    });
    return updated;
  }

  /**
   * Lock a PAID payroll run and generate immutable payslips atomically inside a DB transaction.
   * Uses run-scoped payslip numbering (PS-YYYYMM-RUNID8-SEQ) to eliminate multi-run collisions.
   */
  static async lockRun(organizationId: string, runId: string, userId: string) {
    const { updatedRun, payslipCount } = await db.transaction(async (tx) => {
      const run = await PayrollRunRepository.findById(runId, organizationId, tx);
      if (!run) throw new AppError("Run not found", 404, "RUN_NOT_FOUND");

      if (run.status !== "PAID") {
        throw new AppError("Only PAID runs can be locked", 400, "INVALID_STATE");
      }

      const period = await PayrollPeriodRepository.findById(run.payrollPeriodId, organizationId, tx);
      if (!period) throw new AppError("Period not found", 404, "PERIOD_NOT_FOUND");

      const items = await PayrollItemRepository.findByRunId(organizationId, runId, tx);
      const yearMonth = period.periodStart.replace(/-/g, "").substring(0, 6);
      const runTag = runId.replace(/-/g, "").substring(0, 8).toUpperCase();

      const payslipsData = items.map((item, index) => {
        const seq = (index + 1).toString().padStart(4, "0");
        const payslipNumber = `PS-${yearMonth}-${runTag}-${seq}`;

        const snapshot = item.calculationSnapshot as unknown as {
          salary?: { currency?: string };
        };
        const currency = (snapshot?.salary?.currency || "USD").toUpperCase();
        const totalDeductions = MoneyService.add(
          item.deductionAmount || "0",
          item.unpaidAbsenceAmount || "0",
          currency
        );

        return {
          organizationId,
          payrollRunId: runId,
          employeeId: item.employeeId,
          payrollItemId: item.id,
          payslipNumber,
          periodStart: period.periodStart,
          periodEnd: period.periodEnd,
          grossPay: item.grossPay,
          totalDeductions,
          netPay: item.netPay,
          currency,
          createdBy: userId,
        };
      });

      await PayslipRepository.insertBatch(organizationId, runId, payslipsData, tx);

      const lockedRun = await PayrollRunRepository.updateStatus(
        runId,
        organizationId,
        run.version,
        "LOCKED",
        userId,
        tx
      );
      if (!lockedRun) {
        throw new AppError("Payroll run was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
      }

      const lockedPeriod = await PayrollPeriodRepository.updateStatus(
        period.id,
        organizationId,
        period.version,
        "LOCKED",
        userId,
        tx
      );
      if (!lockedPeriod) {
        throw new AppError("Payroll period was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
      }

      return { updatedRun: lockedRun, payslipCount: payslipsData.length };
    });

    await AuditService.log({
      organizationId,
      userId,
      action: "PAYROLL_RUN_LOCKED",
      entity: "payroll_runs",
      entityId: runId,
      details: {
        payslipsGenerated: payslipCount,
      },
    });

    return updatedRun;
  }
}
