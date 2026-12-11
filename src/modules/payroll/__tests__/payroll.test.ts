import { describe, it, expect, vi, beforeEach } from "vitest";
import { PayrollEngine } from "../engine/payroll-engine";
import { PayrollService } from "../services/payroll.service";
import { MoneyService } from "../services/money.service";
import { PayrollPeriodRepository } from "../repository/payroll-period.repository";
import { PayrollRunRepository } from "../repository/payroll-run.repository";
import { PayrollItemRepository } from "../repository/payroll-item.repository";
import { PayslipRepository } from "../repository/payslip.repository";
import { SalaryRepository } from "../repository/salary.repository";
import { AttendanceSummaryService } from "@/modules/attendance-engine";
import { LeaveService } from "@/modules/leave/service/leave.service";
import { employeeRepository } from "@/modules/employees/repository/employee.repository";

// Mock dependencies — pure isolated unit tests (zero DB access)
vi.mock("@/db", () => ({
  db: {
    transaction: vi.fn(async (cb) => await cb({})),
  },
}));

vi.mock("../repository/payroll-period.repository");
vi.mock("../repository/payroll-run.repository");
vi.mock("../repository/payroll-item.repository");
vi.mock("../repository/payslip.repository");
vi.mock("../repository/salary.repository");
vi.mock("@/modules/employees/repository/employee.repository");
vi.mock("@/modules/attendance-engine");
vi.mock("@/modules/leave/service/leave.service");
vi.mock("@/modules/audit/service/audit.service");

describe("Payroll Backend Unit Tests", () => {
  const orgId = "org-1";
  const creatorId = "user-creator";
  const approverId = "user-approver";
  const runId = "12345678-1111-4111-8111-111111111111";
  const periodId = "period-1";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("MoneyService (Currency-Aware BigInt Precision)", () => {
    it("handles 2-decimal addition without floating-point drift", () => {
      expect(MoneyService.add("100.50", "200.75", "USD")).toBe("301.25");
      expect(MoneyService.add("0.10", "0.20", "INR")).toBe("0.30");
    });

    it("handles 3-decimal GCC currencies (BHD, KWD, OMR) cleanly", () => {
      expect(MoneyService.add("500.125", "125.375", "BHD")).toBe("625.500");
      expect(MoneyService.subtract("1000.000", "250.335", "BHD")).toBe("749.665");
      expect(MoneyService.multiply("10.250", "1.5", "KWD")).toBe("15.375");
      expect(MoneyService.multiplyDivide("1000.000", 30, 30, "BHD")).toBe("1000.000");
    });

    it("handles subtraction, multiplication, and division with deterministic rounding", () => {
      expect(MoneyService.subtract("300.00", "150.55")).toBe("149.45");
      expect(MoneyService.multiply("10.50", "2.5")).toBe("26.25");
      expect(MoneyService.divide("1000.00", "3")).toBe("333.33");
    });
  });

  describe("PayrollEngine (Calculations & Accounting Identity)", () => {
    const setupMocks = ({
      basicSalary = "3000.00",
      overtimeRate = "0.00",
      currency = "USD",
      workingDays = 20,
      presentDays = 20,
      overtimeHours = 0,
      absentDays = 0,
      paidLeaveDays = 0,
      unpaidLeaveDays = 0,
      allowances = [] as Array<{ name: string; amount: string }>,
      deductions = [] as Array<{ name: string; amount: string }>,
    } = {}) => {
      const mockRun = {
        id: runId,
        status: "DRAFT",
        payrollPeriodId: periodId,
        version: 1,
        createdBy: creatorId,
      };
      const mockPeriod = {
        id: periodId,
        periodStart: "2026-10-01",
        periodEnd: "2026-10-31",
        version: 1,
        status: "DRAFT",
      };

      vi.mocked(PayrollRunRepository.findById).mockResolvedValue(mockRun as never);
      vi.mocked(PayrollPeriodRepository.findById).mockResolvedValue(mockPeriod as never);
      vi.mocked(PayrollRunRepository.updateStatus)
        .mockResolvedValueOnce({ ...mockRun, status: "CALCULATING", version: 2 } as never)
        .mockResolvedValueOnce({ ...mockRun, status: "REVIEW", version: 3 } as never);

      vi.mocked(SalaryRepository.listEffectiveForPeriod).mockResolvedValue([
        {
          id: "sal-1",
          employeeId: "emp-1",
          currency,
          payFrequency: "MONTHLY",
          basicSalary,
          overtimeRate,
          workingDaysPerPeriod: workingDays,
          workingHoursPerDay: "8",
          fixedAllowances: allowances,
          fixedDeductions: deductions,
        } as never,
      ]);

      vi.mocked(employeeRepository.listActive).mockResolvedValue([
        {
          id: "emp-1",
          organizationId: orgId,
          name: "Ahmed Ali",
          employeeCode: "EMP-001",
          department: "Operations",
          designation: "Engineer",
        } as never,
      ]);

      vi.mocked(AttendanceSummaryService.getBatchAttendancePayrollSummaries).mockResolvedValue({
        "emp-1": {
          employeeId: "emp-1",
          periodStart: new Date("2026-10-01T00:00:00Z"),
          periodEnd: new Date("2026-10-31T00:00:00Z"),
          scheduledDays: workingDays,
          presentDays,
          absentDays,
          overtimeHours,
          missingCheckoutDays: 0,
          attendanceWarningDays: 0,
        },
      });

      vi.mocked(LeaveService.getBatchPayrollSummaries).mockResolvedValue({
        "emp-1": {
          employeeId: "emp-1",
          periodStart: new Date("2026-10-01T00:00:00Z"),
          periodEnd: new Date("2026-10-31T00:00:00Z"),
          paidLeaveDays,
          unpaidLeaveDays,
          approvedLeaveDays: paidLeaveDays + unpaidLeaveDays,
        },
      });
    };

    it("calculates basic salary cleanly for 100% present employee", async () => {
      setupMocks({ basicSalary: "3000.00", presentDays: 20 });
      await PayrollEngine.calculateRun(orgId, runId, creatorId);
      expect(PayrollItemRepository.insertBatch).toHaveBeenCalledWith(
        orgId,
        runId,
        expect.arrayContaining([
          expect.objectContaining({
            basicSalary: "3000.00",
            grossPay: "3000.00",
            unpaidAbsenceAmount: "0.00",
            netPay: "3000.00",
          }),
        ]),
        expect.anything()
      );
    });

    it("calculates overtime accurately and adds it to Gross", async () => {
      setupMocks({ basicSalary: "3000.00", overtimeRate: "20.00", overtimeHours: 5 });
      await PayrollEngine.calculateRun(orgId, runId, creatorId);
      expect(PayrollItemRepository.insertBatch).toHaveBeenCalledWith(
        orgId,
        runId,
        expect.arrayContaining([
          expect.objectContaining({ overtimeAmount: "100.00", grossPay: "3100.00", netPay: "3100.00" }),
        ]),
        expect.anything()
      );
    });

    it("covers absent days with approved paid leave (zero unpaid deduction)", async () => {
      setupMocks({ basicSalary: "3000.00", presentDays: 18, absentDays: 2, paidLeaveDays: 2 });
      await PayrollEngine.calculateRun(orgId, runId, creatorId);
      expect(PayrollItemRepository.insertBatch).toHaveBeenCalledWith(
        orgId,
        runId,
        expect.arrayContaining([
          expect.objectContaining({ unpaidAbsenceAmount: "0.00", grossPay: "3000.00", netPay: "3000.00" }),
        ]),
        expect.anything()
      );
    });

    it("preserves Gross - TotalDeductions = Net when unpaid leave is deducted", async () => {
      // 2 days unpaid leave. Basic = 3000 / 20 = 150/day -> 300 deduction.
      // Gross = 3000.00 (Earnings), unpaidAbsenceAmount = 300.00 (Deductions), Net = 2700.00
      setupMocks({ basicSalary: "3000.00", presentDays: 18, absentDays: 0, unpaidLeaveDays: 2 });
      await PayrollEngine.calculateRun(orgId, runId, creatorId);
      expect(PayrollItemRepository.insertBatch).toHaveBeenCalledWith(
        orgId,
        runId,
        expect.arrayContaining([
          expect.objectContaining({
            grossPay: "3000.00",
            unpaidAbsenceAmount: "300.00",
            netPay: "2700.00",
          }),
        ]),
        expect.anything()
      );
    });

    it("floors net pay at zero when total deductions exceed gross", async () => {
      setupMocks({
        basicSalary: "3000.00",
        presentDays: 0,
        absentDays: 20,
        deductions: [{ name: "Penalty", amount: "4000.00" }],
      });
      await PayrollEngine.calculateRun(orgId, runId, creatorId);
      expect(PayrollItemRepository.insertBatch).toHaveBeenCalledWith(
        orgId,
        runId,
        expect.arrayContaining([
          expect.objectContaining({
            grossPay: "3000.00",
            unpaidAbsenceAmount: "3000.00",
            deductionAmount: "4000.00",
            netPay: "0.00",
          }),
        ]),
        expect.anything()
      );
    });

    it("supports 3-decimal BHD payroll calculations end-to-end", async () => {
      setupMocks({
        basicSalary: "600.000",
        currency: "BHD",
        workingDays: 30,
        presentDays: 28,
        absentDays: 2,
        allowances: [{ name: "Housing", amount: "100.500" }],
        deductions: [{ name: "GOSI", amount: "42.000" }],
      });
      // Gross = 600.000 + 100.500 = 700.500
      // Unpaid absence = 600.000 * 2 / 30 = 40.000
      // Total deductions = 42.000 + 40.000 = 82.000
      // Net = 700.500 - 82.000 = 618.500
      await PayrollEngine.calculateRun(orgId, runId, creatorId);
      expect(PayrollItemRepository.insertBatch).toHaveBeenCalledWith(
        orgId,
        runId,
        expect.arrayContaining([
          expect.objectContaining({
            basicSalary: "600.000",
            allowanceAmount: "100.500",
            grossPay: "700.500",
            unpaidAbsenceAmount: "40.000",
            deductionAmount: "42.000",
            netPay: "618.500",
          }),
        ]),
        expect.anything()
      );
    });
  });

  describe("State Machine Transitions & Governance", () => {
    it("creates DRAFT payroll period when no overlap exists", async () => {
      vi.mocked(PayrollPeriodRepository.findOverlapping).mockResolvedValue([]);
      vi.mocked(PayrollPeriodRepository.create).mockResolvedValue({ id: periodId, status: "DRAFT" } as never);
      const period = await PayrollService.createPeriod(orgId, creatorId, {
        name: "October 2026",
        periodStart: "2026-10-01",
        periodEnd: "2026-10-31",
      });
      expect(period.status).toBe("DRAFT");
    });

    it("rejects overlapping payroll periods", async () => {
      vi.mocked(PayrollPeriodRepository.findOverlapping).mockResolvedValue([{ id: "existing-period" } as never]);
      await expect(
        PayrollService.createPeriod(orgId, creatorId, {
          name: "Overlap Period",
          periodStart: "2026-10-15",
          periodEnd: "2026-11-15",
        })
      ).rejects.toThrow("overlapping");
    });

    it("reverts run to DRAFT when calculation fails", async () => {
      vi.mocked(PayrollRunRepository.findById)
        .mockResolvedValueOnce({ id: runId, status: "DRAFT", payrollPeriodId: periodId, version: 1 } as never)
        .mockResolvedValueOnce({ id: runId, status: "CALCULATING", payrollPeriodId: periodId, version: 2 } as never);
      vi.mocked(PayrollPeriodRepository.findById).mockResolvedValue({
        id: periodId,
        periodStart: "2026-10-01",
        periodEnd: "2026-10-31",
      } as never);
      vi.mocked(PayrollRunRepository.updateStatus).mockResolvedValue({
        id: runId,
        status: "CALCULATING",
        version: 2,
      } as never);
      vi.mocked(SalaryRepository.listEffectiveForPeriod).mockResolvedValue([]);
      vi.mocked(employeeRepository.listActive).mockResolvedValue([]);

      await expect(PayrollEngine.calculateRun(orgId, runId, creatorId)).rejects.toThrow(
        "No active salary configurations found."
      );
      expect(PayrollRunRepository.updateStatus).toHaveBeenCalledWith(runId, orgId, 2, "DRAFT", creatorId);
    });

    it("enforces Maker-Checker separation on approveRun (blocks self-approval)", async () => {
      vi.mocked(PayrollRunRepository.findById).mockResolvedValue({
        id: runId,
        status: "REVIEW",
        payrollPeriodId: periodId,
        version: 2,
        createdBy: creatorId,
      } as never);

      await expect(PayrollService.approveRun(orgId, runId, creatorId)).rejects.toThrow("Maker-checker");
    });

    it("approves REVIEW run when approver differs from creator", async () => {
      vi.mocked(PayrollRunRepository.findById).mockResolvedValue({
        id: runId,
        status: "REVIEW",
        payrollPeriodId: periodId,
        version: 2,
        createdBy: creatorId,
      } as never);
      vi.mocked(PayrollRunRepository.updateStatus).mockResolvedValue({
        id: runId,
        status: "APPROVED",
        version: 3,
      } as never);
      vi.mocked(PayrollPeriodRepository.findById).mockResolvedValue({
        id: periodId,
        status: "DRAFT",
        version: 1,
      } as never);
      vi.mocked(PayrollPeriodRepository.updateStatus).mockResolvedValue({
        id: periodId,
        status: "APPROVED",
        version: 2,
      } as never);

      const run = await PayrollService.approveRun(orgId, runId, approverId);
      expect(run.status).toBe("APPROVED");
    });

    it("locks PAID run and generates run-scoped payslip numbers atomically", async () => {
      vi.mocked(PayrollRunRepository.findById).mockResolvedValue({
        id: runId,
        status: "PAID",
        payrollPeriodId: periodId,
        version: 4,
      } as never);
      vi.mocked(PayrollPeriodRepository.findById).mockResolvedValue({
        id: periodId,
        periodStart: "2026-10-01",
        periodEnd: "2026-10-31",
        version: 3,
      } as never);
      vi.mocked(PayrollItemRepository.findByRunId).mockResolvedValue([
        {
          id: "item-1",
          employeeId: "emp-1",
          grossPay: "700.500",
          deductionAmount: "42.000",
          unpaidAbsenceAmount: "40.000",
          netPay: "618.500",
          calculationSnapshot: { salary: { currency: "BHD" } },
        } as never,
      ]);
      vi.mocked(PayrollRunRepository.updateStatus).mockResolvedValue({ id: runId, status: "LOCKED" } as never);
      vi.mocked(PayrollPeriodRepository.updateStatus).mockResolvedValue({ id: periodId, status: "LOCKED" } as never);

      const locked = await PayrollService.lockRun(orgId, runId, approverId);
      expect(locked.status).toBe("LOCKED");
      expect(PayslipRepository.insertBatch).toHaveBeenCalledWith(
        orgId,
        runId,
        expect.arrayContaining([
          expect.objectContaining({
            organizationId: orgId,
            payslipNumber: "PS-202610-12345678-0001",
            currency: "BHD",
            totalDeductions: "82.000",
            netPay: "618.500",
          }),
        ]),
        expect.anything()
      );
    });

    it("forbids recalculating a LOCKED run", async () => {
      vi.mocked(PayrollRunRepository.findById).mockResolvedValue({ id: runId, status: "LOCKED" } as never);
      await expect(PayrollEngine.calculateRun(orgId, runId, creatorId)).rejects.toThrow(
        "Can only calculate DRAFT, CALCULATING, or REVIEW runs."
      );
    });
  });
});
