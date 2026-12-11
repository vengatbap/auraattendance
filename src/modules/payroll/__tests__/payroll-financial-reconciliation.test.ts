import { describe, it, expect } from "vitest";
import { MoneyService } from "@/modules/payroll/services/money.service";
import { PayrollEngine } from "@/modules/payroll/engine/payroll-engine";
import { PayrollCalculationContext } from "../types";

function buildContext(overrides: {
  currency?: string;
  basicSalary: string;
  workingDays?: number;
  presentDays?: number;
  absentDays?: number;
  paidLeaveDays?: number;
  unpaidLeaveDays?: number;
  overtimeHours?: number;
  overtimeRate?: string;
  allowances?: Array<{ name: string; amount: string }>;
  deductions?: Array<{ name: string; amount: string }>;
}): PayrollCalculationContext {
  const currency = overrides.currency ?? "USD";
  const workingDays = overrides.workingDays ?? 22;
  const zero = MoneyService.zero(currency);

  return {
    organizationId: "org-recon",
    employeeId: "emp-recon",
    employee: {
      id: "emp-recon",
      name: "Reconciliation Test Employee",
      employeeCode: "EMP-900",
      department: "Finance",
      designation: "Analyst",
    },
    periodStart: new Date("2026-10-01T00:00:00Z"),
    periodEnd: new Date("2026-10-31T00:00:00Z"),
    salary: {
      id: "sal-recon",
      currency,
      payFrequency: "MONTHLY",
      basicSalary: overrides.basicSalary,
      overtimeRate: overrides.overtimeRate ?? zero,
      workingDaysPerPeriod: String(workingDays),
      workingHoursPerDay: "8",
      fixedAllowances: overrides.allowances ?? [],
      fixedDeductions: overrides.deductions ?? [],
    },
    attendance: {
      employeeId: "emp-recon",
      periodStart: new Date("2026-10-01T00:00:00Z"),
      periodEnd: new Date("2026-10-31T00:00:00Z"),
      scheduledDays: workingDays,
      presentDays: overrides.presentDays ?? workingDays,
      absentDays: overrides.absentDays ?? 0,
      overtimeHours: overrides.overtimeHours ?? 0,
      missingCheckoutDays: 0,
      attendanceWarningDays: 0,
    },
    leave: {
      employeeId: "emp-recon",
      periodStart: new Date("2026-10-01T00:00:00Z"),
      periodEnd: new Date("2026-10-31T00:00:00Z"),
      paidLeaveDays: overrides.paidLeaveDays ?? 0,
      unpaidLeaveDays: overrides.unpaidLeaveDays ?? 0,
      approvedLeaveDays: (overrides.paidLeaveDays ?? 0) + (overrides.unpaidLeaveDays ?? 0),
    },
    overtimeHours: String(overrides.overtimeHours ?? 0),
    overtimeAmount: zero,
    allowanceAmount: zero,
    deductionAmount: zero,
    unpaidAbsenceAmount: zero,
    grossPay: zero,
    netPay: zero,
    calculationSnapshot: {} as PayrollCalculationContext["calculationSnapshot"],
  };
}

describe("Independent Payroll Financial Reconciliation & Precision Audit", () => {
  describe("1. MoneyService BigInt Exact Precision & Multi-Currency Arithmetic", () => {
    it("zero floating-point drift on 2-decimal USD/INR/SAR/AED", () => {
      expect(MoneyService.add("0.10", "0.20", "USD")).toBe("0.30");
      expect(MoneyService.subtract("1000.00", "236.36", "INR")).toBe("763.64");
      expect(MoneyService.multiply("145.45", "1.5", "SAR")).toBe("218.18");
      expect(MoneyService.divide("3200.00", 22, "AED")).toBe("145.45");
    });

    it("exact 3-decimal precision for GCC Dinars/Rials (BHD, KWD, OMR)", () => {
      expect(MoneyService.add("125.125", "74.875", "BHD")).toBe("200.000");
      expect(MoneyService.divide("1000.000", 3, "BHD")).toBe("333.333");
      expect(MoneyService.multiplyDivide("1000.000", 3, 3, "BHD")).toBe("1000.000");
    });

    it("normalizes trailing zeros from PostgreSQL numeric(18,4)", () => {
      expect(MoneyService.normalize("500.1250", "BHD")).toBe("500.125");
      expect(MoneyService.normalize("25000.5000", "INR")).toBe("25000.50");
    });
  });

  describe("2. Real PayrollEngine Pipeline Reconciliation across GCC & South India Scenarios", () => {
    it("Scenario 1: Normal Employee (100% present)", () => {
      const ctx = buildContext({ basicSalary: "3200.00", presentDays: 22 });
      PayrollEngine.executeCalculationPipeline(ctx);
      expect(ctx.grossPay).toBe("3200.00");
      expect(ctx.unpaidAbsenceAmount).toBe("0.00");
      expect(ctx.netPay).toBe("3200.00");
    });

    it("Scenario 2: Approved Paid Leave (20 present + 2 paid leave)", () => {
      const ctx = buildContext({ basicSalary: "2800.00", presentDays: 20, absentDays: 2, paidLeaveDays: 2 });
      PayrollEngine.executeCalculationPipeline(ctx);
      expect(ctx.unpaidAbsenceAmount).toBe("0.00");
      expect(ctx.grossPay).toBe("2800.00");
      expect(ctx.netPay).toBe("2800.00");
    });

    it("Scenario 3: Unpaid Absence (single multiplyDivide prevents daily-rate rounding drift)", () => {
      // 2600.00 * 2 / 22 = 236.3636... -> 236.36
      const ctx = buildContext({ basicSalary: "2600.00", presentDays: 20, absentDays: 2 });
      PayrollEngine.executeCalculationPipeline(ctx);
      expect(ctx.grossPay).toBe("2600.00");
      expect(ctx.unpaidAbsenceAmount).toBe("236.36");
      expect(ctx.netPay).toBe("2363.64");
    });

    it("Scenario 4: Overtime Calculation", () => {
      const ctx = buildContext({ basicSalary: "2750.00", overtimeRate: "18.77", overtimeHours: 1.5 });
      PayrollEngine.executeCalculationPipeline(ctx);
      expect(ctx.overtimeAmount).toBe("28.16");
      expect(ctx.grossPay).toBe("2778.16");
      expect(ctx.netPay).toBe("2778.16");
    });

    it("Scenario 5: Bahrain (BHD 3-decimal) Mixed Allowances, Overtime, Unpaid Leave & GOSI", () => {
      const ctx = buildContext({
        currency: "BHD",
        basicSalary: "650.000",
        workingDays: 26,
        presentDays: 24,
        absentDays: 0,
        unpaidLeaveDays: 2,
        overtimeRate: "3.125",
        overtimeHours: 4,
        allowances: [
          { name: "Housing", amount: "150.000" },
          { name: "Transport", amount: "50.250" },
        ],
        deductions: [{ name: "GOSI 7%", amount: "45.500" }],
      });
      PayrollEngine.executeCalculationPipeline(ctx);
      // Earnings: 650.000 + 200.250 + (3.125*4 = 12.500) = 862.750
      // Unpaid leave: 650.000 * 2 / 26 = 50.000
      // Total deductions: 45.500 + 50.000 = 95.500
      // Net: 862.750 - 95.500 = 767.250
      expect(ctx.allowanceAmount).toBe("200.250");
      expect(ctx.overtimeAmount).toBe("12.500");
      expect(ctx.grossPay).toBe("862.750");
      expect(ctx.unpaidAbsenceAmount).toBe("50.000");
      expect(ctx.deductionAmount).toBe("45.500");
      expect(ctx.netPay).toBe("767.250");
      expect(ctx.calculationSnapshot.calculations.totalDeductions).toBe("95.500");
      expect(
        MoneyService.subtract(
          ctx.grossPay,
          ctx.calculationSnapshot.calculations.totalDeductions,
          "BHD"
        )
      ).toBe(ctx.netPay);
    });

    it("Scenario 6: India (INR 2-decimal) Mixed Allowances & Statutory Deductions", () => {
      const ctx = buildContext({
        currency: "INR",
        basicSalary: "30000.00",
        workingDays: 30,
        presentDays: 29,
        absentDays: 1,
        allowances: [{ name: "HRA", amount: "12000.00" }],
        deductions: [
          { name: "EPF", amount: "1800.00" },
          { name: "Professional Tax", amount: "200.00" },
        ],
      });
      PayrollEngine.executeCalculationPipeline(ctx);
      // Gross = 42000.00; Unpaid absence = 1000.00; Fixed ded = 2000.00; Net = 39000.00
      expect(ctx.grossPay).toBe("42000.00");
      expect(ctx.unpaidAbsenceAmount).toBe("1000.00");
      expect(ctx.deductionAmount).toBe("2000.00");
      expect(ctx.netPay).toBe("39000.00");
    });
  });
});
