import { describe, it, expect } from "vitest";
import { calculateWorkingLeaveDays } from "@/modules/leave/service/leave-ledger.service";
import {
  calculateShiftDurationMinutes,
  validateRestPeriodHours,
  reconcileAttendanceAgainstShift,
} from "@/modules/scheduling/scheduling.service";
import {
  generateXlsxBuffer,
  generatePdfReportBuffer,
  generatePayslipPdfBuffer,
} from "@/modules/reports/service/export-generator.service";
import {
  SUPPORTED_LOCALES,
  getLocaleDirection,
  translate,
} from "@/modules/i18n/translations";
import { formatLocalizedCurrency, formatHijriDate } from "@/modules/i18n/format";
import { ComplianceService } from "@/modules/compliance/compliance.service";

describe("Phase 3, 4 & 5 Feature Verification Unit Tests", () => {
  describe("Phase 3 — Holiday & Weekend-Aware Working Leave Days", () => {
    it("excludes Bahrain Fri/Sat weekend and National Day public holidays", () => {
      // 2026-12-14 (Mon) to 2026-12-20 (Sun):
      // Mon 14 (work), Tue 15 (work), Wed 16 (Holiday), Thu 17 (Holiday), Fri 18 (Wknd), Sat 19 (Wknd), Sun 20 (work) => 3 days
      const days = calculateWorkingLeaveDays({
        startDate: "2026-12-14",
        endDate: "2026-12-20",
        weekendDays: [5, 6],
        holidayDates: ["2026-12-16", "2026-12-17"],
      });
      expect(days).toBe(3);
    });

    it("supports half-day leave (0.5) on a working day and 0 on a weekend", () => {
      expect(
        calculateWorkingLeaveDays({
          startDate: "2026-10-12", // Monday
          endDate: "2026-10-12",
          weekendDays: [5, 6],
          isHalfDay: true,
        })
      ).toBe(0.5);

      expect(
        calculateWorkingLeaveDays({
          startDate: "2026-10-16", // Friday (GCC weekend)
          endDate: "2026-10-16",
          weekendDays: [5, 6],
          isHalfDay: true,
        })
      ).toBe(0);
    });
  });

  describe("Phase 4 — Shift Scheduling, Overnight Math, Rest Periods & XLSX/PDF Exports", () => {
    it("calculates overnight shift duration accurately across midnight", () => {
      // 22:00 -> 06:00 (480 mins) minus 60m break = 420 mins (7 hours)
      expect(calculateShiftDurationMinutes("22:00", "06:00", 60, true)).toBe(420);
      // Standard 08:00 -> 17:00 minus 60m break = 480 mins (8 hours)
      expect(calculateShiftDurationMinutes("08:00", "17:00", 60, false)).toBe(480);
    });

    it("enforces minimum 11-hour rest period between consecutive shifts", () => {
      const prevEnd = new Date("2026-10-10T06:00:00Z");
      const tooSoon = new Date("2026-10-10T14:00:00Z"); // 8h rest
      const compliant = new Date("2026-10-10T18:00:00Z"); // 12h rest

      expect(validateRestPeriodHours(prevEnd, tooSoon, 11).valid).toBe(false);
      expect(validateRestPeriodHours(prevEnd, compliant, 11).valid).toBe(true);
    });

    it("reconciles regular vs holiday 2.0x overtime accurately", () => {
      const holidayWork = reconcileAttendanceAgainstShift({
        checkInTime: new Date("2026-12-16T08:00:00Z"),
        checkOutTime: new Date("2026-12-16T14:00:00Z"),
        scheduledDurationMinutes: 480,
        isPublicHoliday: true,
        holidayOvertimeMultiplier: 2.0,
      });
      expect(holidayWork.regularHours).toBe(0);
      expect(holidayWork.overtimeHours).toBe(6);
      expect(holidayWork.overtimeMultiplier).toBe(2.0);
    });

    it("generates valid XLSX (ExcelJS ZIP) and PDF (pdf-lib %PDF-) buffers", async () => {
      const xlsx = await generateXlsxBuffer("Attendance", [
        { Employee: "Ahmed Ali", NetPay: "618.500", FormulaAttempt: "=CMD|calc" },
      ]);
      expect(xlsx.length).toBeGreaterThan(500);
      // XLSX is a ZIP archive starting with PK\x03\x04
      expect(xlsx.subarray(0, 2).toString("ascii")).toBe("PK");

      const pdfReport = await generatePdfReportBuffer({
        title: "Payroll Detail Report",
        subtitle: "2026-10-01 to 2026-10-31",
        rows: [{ Employee: "Ahmed Ali", Currency: "BHD", NetPay: "618.500" }],
      });
      expect(pdfReport.subarray(0, 5).toString("ascii")).toBe("%PDF-");

      const pdfPayslip = await generatePayslipPdfBuffer({
        companyName: "Bahrain Water Services",
        payslipNumber: "PS-202610-12345678-0001",
        periodStart: "2026-10-01",
        periodEnd: "2026-10-31",
        issuedAt: "2026-10-31",
        employeeName: "Ahmed Ali",
        employeeCode: "BH-001",
        department: "Operations",
        designation: "Engineer",
        currency: "BHD",
        basicSalary: "600.000",
        allowanceAmount: "100.500",
        overtimeAmount: "0.000",
        grossPay: "700.500",
        deductionAmount: "42.000",
        unpaidAbsenceAmount: "40.000",
        totalDeductions: "82.000",
        netPay: "618.500",
        presentDays: "24",
        paidLeaveDays: "0",
        unpaidLeaveDays: "2",
        absentDays: "0",
      });
      expect(pdfPayslip.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    });
  });

  describe("Phase 5 — Arabic RTL, 6-Language i18n & GCC / South India Jurisdiction Packs", () => {
    it("supports all 6 languages with Arabic RTL direction and localized formatting", () => {
      expect(SUPPORTED_LOCALES.map((l) => l.code)).toEqual(["en", "ar", "ta", "ml", "kn", "te"]);
      expect(getLocaleDirection("ar")).toBe("rtl");
      expect(getLocaleDirection("en")).toBe("ltr");
      expect(translate("ar", "nav.payroll")).toBe("الرواتب");
      expect(translate("ta", "nav.attendance")).toBe("வருகைப்பதிவு");

      expect(formatLocalizedCurrency("125000.50", "INR", "en")).toContain("1,25,000.50");
      expect(formatLocalizedCurrency("500.125", "BHD", "en")).toContain("500.125");
      expect(formatHijriDate("2026-03-01T00:00:00Z", "ar")).toBeTruthy();
    });

    it("validates all 6 GCC countries and 5 South India states + national IDs", () => {
      const packs = ComplianceService.listJurisdictions();
      expect(packs.map((p) => p.code)).toEqual(["BH", "SA", "AE", "QA", "KW", "OM", "IN"]);
      const india = packs.find((p) => p.code === "IN");
      expect(india?.states.map((s) => s.code)).toEqual(["TN", "KL", "KA", "AP", "TS"]);

      expect(ComplianceService.validateNationalId("BH", "900123456")).toBe(true);
      expect(ComplianceService.validateNationalId("SA", "2123456789")).toBe(true);
      expect(ComplianceService.validateNationalId("AE", "784-1990-1234567-1")).toBe(true);
      expect(ComplianceService.validateNationalId("IN", "ABCDE1234F")).toBe(true);
      expect(ComplianceService.validateNationalId("BH", "INVALID")).toBe(false);
    });
  });
});
