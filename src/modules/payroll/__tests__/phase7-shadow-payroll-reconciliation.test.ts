import { describe, it, expect } from "vitest";
import { PayrollEngine } from "@/modules/payroll/engine/payroll-engine";
import { MoneyService } from "@/modules/payroll/services/money.service";
import { ComplianceService } from "@/modules/compliance/compliance.service";
import type { PayrollCalculationContext } from "@/modules/payroll/types";

function runEmployeePayrollCycle(params: {
  employeeCode: string;
  name: string;
  currency: string;
  basicSalary: string;
  workingDays: number;
  presentDays: number;
  absentDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  overtimeHours: number;
  overtimeRate: string;
  allowances: Array<{ name: string; amount: string }>;
  deductions: Array<{ name: string; amount: string }>;
}) {
  const zero = MoneyService.zero(params.currency);
  const ctx: PayrollCalculationContext = {
    organizationId: "shadow-org",
    employeeId: params.employeeCode,
    employee: {
      id: params.employeeCode,
      name: params.name,
      employeeCode: params.employeeCode,
      department: "Operations",
      designation: "Staff",
    },
    periodStart: new Date("2026-10-01T00:00:00Z"),
    periodEnd: new Date("2026-10-31T00:00:00Z"),
    salary: {
      id: `sal-${params.employeeCode}`,
      currency: params.currency,
      payFrequency: "MONTHLY",
      basicSalary: params.basicSalary,
      overtimeRate: params.overtimeRate,
      workingDaysPerPeriod: String(params.workingDays),
      workingHoursPerDay: "8",
      fixedAllowances: params.allowances,
      fixedDeductions: params.deductions,
    },
    attendance: {
      employeeId: params.employeeCode,
      periodStart: new Date("2026-10-01T00:00:00Z"),
      periodEnd: new Date("2026-10-31T00:00:00Z"),
      scheduledDays: params.workingDays,
      presentDays: params.presentDays,
      absentDays: params.absentDays,
      overtimeHours: params.overtimeHours,
      missingCheckoutDays: 0,
      attendanceWarningDays: 0,
    },
    leave: {
      employeeId: params.employeeCode,
      periodStart: new Date("2026-10-01T00:00:00Z"),
      periodEnd: new Date("2026-10-31T00:00:00Z"),
      paidLeaveDays: params.paidLeaveDays,
      unpaidLeaveDays: params.unpaidLeaveDays,
      approvedLeaveDays: params.paidLeaveDays + params.unpaidLeaveDays,
    },
    overtimeHours: String(params.overtimeHours),
    overtimeAmount: zero,
    allowanceAmount: zero,
    deductionAmount: zero,
    unpaidAbsenceAmount: zero,
    grossPay: zero,
    netPay: zero,
    calculationSnapshot: {} as PayrollCalculationContext["calculationSnapshot"],
  };

  PayrollEngine.executeCalculationPipeline(ctx);
  return ctx;
}

describe("Phase 7: 2-Cycle Shadow Payroll Reconciliation (BHD 3-Decimal & INR 2-Decimal)", () => {
  describe("Tenant A — Bahrain (GCC BHD, 3 decimal fils) — 2 Consecutive Cycles", () => {
    it("Cycle 1 (Oct 2026): Reconciles Bahraini Citizen + Expat to 0.000 BHD variance + valid WPS SIF", () => {
      // Employee 1: Bahraini Citizen — Basic 800.000, Housing 150.000, Transport 50.000
      // SIO Citizen: 8% pension (64.000) + 1% unemployment (8.000) = 72.000 BHD
      const sioCitizen = ComplianceService.calculateStatutory({
        countryCode: "BH",
        nationality: "citizen",
        basicSalary: "800.000",
        grossSalary: "1000.000",
        yearsOfService: 3,
      });
      expect(sioCitizen.totalEmployeeStatutoryDeduction).toBe("72.000");

      const emp1 = runEmployeePayrollCycle({
        employeeCode: "BH-001",
        name: "Hasan Al-Khalifa",
        currency: "BHD",
        basicSalary: "800.000",
        workingDays: 26,
        presentDays: 24,
        absentDays: 2,
        paidLeaveDays: 2, // Covered by approved annual leave
        unpaidLeaveDays: 0,
        overtimeHours: 4,
        overtimeRate: "4.808", // 1.25x hourly
        allowances: [
          { name: "Housing", amount: "150.000" },
          { name: "Transport", amount: "50.000" },
        ],
        deductions: [{ name: "SIO Citizen", amount: sioCitizen.totalEmployeeStatutoryDeduction }],
      });

      // Independent Shadow Verification:
      // OT = 4.808 * 4 = 19.232
      // Gross = 800.000 + 200.000 + 19.232 = 1019.232
      // Deductions = 72.000 + 0.000 = 72.000
      // Net = 947.232
      expect(emp1.grossPay).toBe("1019.232");
      expect(emp1.deductionAmount).toBe("72.000");
      expect(emp1.netPay).toBe("947.232");
      expect(MoneyService.subtract(emp1.netPay, "947.232", "BHD")).toBe("0.000");

      // Employee 2: Expat — Basic 520.000, Housing 100.000, 1% SIO (5.200)
      const sioExpat = ComplianceService.calculateStatutory({
        countryCode: "BH",
        nationality: "expat",
        basicSalary: "520.000",
        grossSalary: "620.000",
        yearsOfService: 4, // EOSB: 3*15 + 1*30 = 75 days -> 520 * 75 / 30 = 1300.000 BHD
      });
      expect(sioExpat.totalEmployeeStatutoryDeduction).toBe("5.200");
      expect(sioExpat.estimatedGratuityOrEosb).toBe("1300.000");

      const emp2 = runEmployeePayrollCycle({
        employeeCode: "BH-002",
        name: "Arjun Nair",
        currency: "BHD",
        basicSalary: "520.000",
        workingDays: 26,
        presentDays: 26,
        absentDays: 0,
        paidLeaveDays: 0,
        unpaidLeaveDays: 0,
        overtimeHours: 0,
        overtimeRate: "0.000",
        allowances: [{ name: "Housing", amount: "100.000" }],
        deductions: [{ name: "SIO Expat 1%", amount: sioExpat.totalEmployeeStatutoryDeduction }],
      });

      expect(emp2.grossPay).toBe("620.000");
      expect(emp2.netPay).toBe("614.800");
      expect(MoneyService.subtract(emp2.netPay, "614.800", "BHD")).toBe("0.000");

      // Run Total & WPS SIF verification
      const runNetTotal = MoneyService.add(emp1.netPay, emp2.netPay, "BHD");
      expect(runNetTotal).toBe("1562.032");

      const sif = ComplianceService.generateWpsSif({
        employerId: "BH-WATER-001",
        bankRoutingCode: "BBKUBHBM",
        periodStart: "2026-10-01",
        periodEnd: "2026-10-31",
        payMonth: "102026",
        rows: [
          {
            employeeCode: "BH-001",
            employeeName: "Hasan Al-Khalifa",
            governmentId: "900123456",
            iban: "BH67BMAG00001299123456",
            netPay: emp1.netPay,
            basicSalary: emp1.salary.basicSalary,
            allowanceAmount: emp1.allowanceAmount,
            deductionAmount: emp1.deductionAmount,
            presentDays: "24",
            currency: "BHD",
          },
          {
            employeeCode: "BH-002",
            employeeName: "Arjun Nair",
            governmentId: "880654321",
            iban: "BH29NBOB00009988776655",
            netPay: emp2.netPay,
            basicSalary: emp2.salary.basicSalary,
            allowanceAmount: emp2.allowanceAmount,
            deductionAmount: emp2.deductionAmount,
            presentDays: "26",
            currency: "BHD",
          },
        ],
      });
      expect(sif.filename).toMatch(/\.sif$/);
      expect(sif.content).toContain("EDR,900123456,BBKUBHBM");
      expect(sif.content).toContain("SCR,BH-WATER-001,BBKUBHBM");
      expect(sif.content).toContain(",2,1562.032,BHD,AURA-PAYROLL");
    });

    it("Cycle 2 (Nov 2026): Reconciles unpaid leave & absence pro-ration to 0.000 BHD variance", () => {
      // Employee 2 takes 2 unpaid leave days in Cycle 2: 520.000 * 2 / 26 = 40.000 BHD deduction
      const emp2Cycle2 = runEmployeePayrollCycle({
        employeeCode: "BH-002",
        name: "Arjun Nair",
        currency: "BHD",
        basicSalary: "520.000",
        workingDays: 26,
        presentDays: 24,
        absentDays: 0,
        paidLeaveDays: 0,
        unpaidLeaveDays: 2,
        overtimeHours: 2.5,
        overtimeRate: "3.125", // 2.5 * 3.125 = 7.8125 -> 7.813
        allowances: [{ name: "Housing", amount: "100.000" }],
        deductions: [{ name: "SIO Expat 1%", amount: "5.200" }],
      });

      // Gross = 520.000 + 100.000 + 7.813 = 627.813
      // Total Deductions = 5.200 + 40.000 = 45.200
      // Net = 582.613
      expect(emp2Cycle2.overtimeAmount).toBe("7.813");
      expect(emp2Cycle2.grossPay).toBe("627.813");
      expect(emp2Cycle2.unpaidAbsenceAmount).toBe("40.000");
      expect(emp2Cycle2.netPay).toBe("582.613");
      expect(MoneyService.subtract(emp2Cycle2.netPay, "582.613", "BHD")).toBe("0.000");
    });
  });

  describe("Tenant B — South India (INR, 2 decimal paisa — TN & KA) — 2 Consecutive Cycles", () => {
    it("Cycle 1 & Cycle 2: Reconciles EPF, ESIC, TN/KA Professional Tax & NEFT export to 0.00 INR variance", () => {
      // Employee 1 (Tamil Nadu): Basic 30,000 + HRA 12,000 = 42,000 Gross
      // EPF = 12% of 15,000 ceiling = 1800.00; ESIC = N/A (>21k); TN PT = 208.33
      const tnStat = ComplianceService.calculateStatutory({
        countryCode: "IN",
        regionState: "TN",
        nationality: "citizen",
        basicSalary: "30000.00",
        grossSalary: "42000.00",
        yearsOfService: 6, // Gratuity: (15/26) * 30000 * 6 = 103846.15
      });
      expect(tnStat.totalEmployeeStatutoryDeduction).toBe("2008.33");
      expect(tnStat.estimatedGratuityOrEosb).toBe("103846.15");

      // Employee 2 (Karnataka): Basic 14,000 + Allowance 4,000 = 18,000 Gross (ESIC applicable!)
      // EPF = 12% of 14,000 = 1680.00; ESIC = 0.75% of 18,000 = 135.00; KA PT (<25k) = 0.00 -> Total 1815.00
      const kaStat = ComplianceService.calculateStatutory({
        countryCode: "IN",
        regionState: "KA",
        nationality: "citizen",
        basicSalary: "14000.00",
        grossSalary: "18000.00",
        yearsOfService: 2, // < 5 yrs -> Gratuity 0.00
      });
      expect(kaStat.totalEmployeeStatutoryDeduction).toBe("1815.00");
      expect(kaStat.estimatedGratuityOrEosb).toBe("0.00");

      // Cycle 1: 100% present
      const c1Emp1 = runEmployeePayrollCycle({
        employeeCode: "IN-TN-001",
        name: "Karthik Subramanian",
        currency: "INR",
        basicSalary: "30000.00",
        workingDays: 30,
        presentDays: 30,
        absentDays: 0,
        paidLeaveDays: 0,
        unpaidLeaveDays: 0,
        overtimeHours: 0,
        overtimeRate: "0.00",
        allowances: [{ name: "HRA", amount: "12000.00" }],
        deductions: [{ name: "EPF + TN PT", amount: tnStat.totalEmployeeStatutoryDeduction }],
      });
      expect(c1Emp1.grossPay).toBe("42000.00");
      expect(c1Emp1.netPay).toBe("39991.67");

      // Cycle 2: Employee 2 has 1 absent day (14000 * 1 / 30 = 466.67) + 2h OT @ 175.00 = 350.00
      const c2Emp2 = runEmployeePayrollCycle({
        employeeCode: "IN-KA-002",
        name: "Priya Gowda",
        currency: "INR",
        basicSalary: "14000.00",
        workingDays: 30,
        presentDays: 29,
        absentDays: 1,
        paidLeaveDays: 0,
        unpaidLeaveDays: 0,
        overtimeHours: 2,
        overtimeRate: "175.00",
        allowances: [{ name: "Conveyance", amount: "4000.00" }],
        deductions: [{ name: "EPF + ESIC", amount: kaStat.totalEmployeeStatutoryDeduction }],
      });
      // Gross = 14000 + 4000 + 350 = 18350.00
      // Total Deductions = 1815.00 + 466.67 = 2281.67
      // Net = 16068.33
      expect(c2Emp2.grossPay).toBe("18350.00");
      expect(c2Emp2.unpaidAbsenceAmount).toBe("466.67");
      expect(c2Emp2.netPay).toBe("16068.33");
      expect(MoneyService.subtract(c2Emp2.netPay, "16068.33", "INR")).toBe("0.00");

      const neft = ComplianceService.generateIndiaNeftCsv({
        companyName: "Aura South Tech Pvt Ltd",
        periodName: "Nov-2026",
        rows: [
          {
            employeeCode: "IN-TN-001",
            employeeName: "Karthik Subramanian",
            governmentId: "ABCDE1234F",
            bankName: "HDFC Bank",
            bankAccountNumber: "50100234567890",
            bankIfsc: "HDFC0000123",
            netPay: c1Emp1.netPay,
            basicSalary: c1Emp1.salary.basicSalary,
            allowanceAmount: c1Emp1.allowanceAmount,
            deductionAmount: c1Emp1.deductionAmount,
            presentDays: "30",
            currency: "INR",
          },
          {
            employeeCode: "IN-KA-002",
            employeeName: "Priya Gowda",
            governmentId: "PQRSX5678K",
            bankName: "ICICI Bank",
            bankAccountNumber: "000401234567",
            bankIfsc: "ICIC0000004",
            netPay: c2Emp2.netPay,
            basicSalary: c2Emp2.salary.basicSalary,
            allowanceAmount: c2Emp2.allowanceAmount,
            deductionAmount: c2Emp2.deductionAmount,
            presentDays: "29",
            currency: "INR",
          },
        ],
      });
      expect(neft.filename).toBe("NEFT_Salary_Nov-2026.csv");
      expect(neft.content).toContain("HDFC0000123,INR,39991.67");
      expect(neft.content).toContain("ICIC0000004,INR,16068.33");
    });
  });
});
