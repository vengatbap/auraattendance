import { GCC_COMPLIANCE_PACKS } from "./gcc-rules";
import { INDIA_COMPLIANCE_PACK, SOUTH_INDIA_STATES } from "./india-rules";
import type {
  CountryJurisdictionPack,
  JurisdictionCode,
  SouthIndiaStateCode,
  StatutoryCalculationInput,
  StatutoryCalculationResult,
} from "./types";
import { sanitizeCSVCell } from "@/lib/csv";

const ALL_PACKS: Record<JurisdictionCode, CountryJurisdictionPack> = {
  ...GCC_COMPLIANCE_PACKS,
  IN: INDIA_COMPLIANCE_PACK,
};

export interface BankExportEmployeeRow {
  employeeCode: string;
  employeeName: string;
  governmentId: string;
  iban?: string | null;
  bankAccountNumber?: string | null;
  bankIfsc?: string | null;
  bankName?: string | null;
  netPay: string;
  basicSalary: string;
  allowanceAmount: string;
  deductionAmount: string;
  presentDays: string;
  currency: string;
}

export class ComplianceService {
  static listJurisdictions() {
    return Object.values(ALL_PACKS).map((p) => ({
      code: p.code,
      name: p.name,
      region: p.region,
      currency: p.currency,
      decimalPlaces: p.decimalPlaces,
      defaultTimezone: p.defaultTimezone,
      weekendDays: p.weekendDays,
      standardDailyHours: p.standardDailyHours,
      ramadanDailyHours: p.ramadanDailyHours ?? null,
      overtimeDayMultiplier: p.overtimeDayMultiplier,
      overtimeNightMultiplier: p.overtimeNightMultiplier,
      overtimeHolidayMultiplier: p.overtimeHolidayMultiplier,
      annualLeaveMinDays: p.annualLeaveMinDays,
      bankExportFormat: p.bankExportFormat,
      idDocumentLabel: p.idDocumentLabel,
      legalReviewStatus: p.legalReviewStatus,
      statuteReference: p.statuteReference,
      states:
        p.code === "IN"
          ? Object.entries(SOUTH_INDIA_STATES).map(([code, s]) => ({
              code: code as SouthIndiaStateCode,
              name: s.name,
            }))
          : [],
    }));
  }

  static getPack(code: string): CountryJurisdictionPack {
    const upper = (code || "BH").toUpperCase() as JurisdictionCode;
    return ALL_PACKS[upper] ?? ALL_PACKS.BH;
  }

  static calculateStatutory(input: StatutoryCalculationInput): StatutoryCalculationResult {
    const pack = this.getPack(input.countryCode);
    return pack.calculateStatutory(input);
  }

  static validateNationalId(countryCode: string, value: string): boolean {
    const pack = this.getPack(countryCode);
    return pack.idPattern.test(value.trim());
  }

  static getPresetHolidaysForYear(
    countryCode: string,
    year: number,
    regionState?: SouthIndiaStateCode | null
  ): Array<{ date: string; name: string; countryCode: string; regionState: string | null }> {
    const pack = this.getPack(countryCode);
    const holidays = pack.defaultHolidays.map((h) => ({
      date: `${year}-${h.mmdd}`,
      name: h.name,
      countryCode: pack.code,
      regionState: null as string | null,
    }));

    if (pack.code === "IN" && regionState && SOUTH_INDIA_STATES[regionState]) {
      for (const sh of SOUTH_INDIA_STATES[regionState].holidays) {
        holidays.push({
          date: `${year}-${sh.mmdd}`,
          name: sh.name,
          countryCode: "IN",
          regionState,
        });
      }
    }

    return holidays;
  }

  /**
   * Generates a GCC WPS-compliant Salary Information File (SIF) text payload.
   * Format: EDR (Employee Detail Records) + SCR (Salary Control Record).
   */
  static generateWpsSif(params: {
    employerId: string;
    bankRoutingCode: string;
    periodStart: string;
    periodEnd: string;
    payMonth: string; // MMYYYY
    rows: BankExportEmployeeRow[];
  }): { content: string; filename: string; mimeType: string } {
    const lines: string[] = [];
    let totalAmount = 0;

    for (const r of params.rows) {
      const iban = (r.iban || r.bankAccountNumber || "").replace(/\s+/g, "");
      const net = Number(r.netPay || 0);
      totalAmount += net;
      const fixedPart = r.netPay;
      const variablePart = "0.000";
      lines.push(
        [
          "EDR",
          r.governmentId || r.employeeCode,
          params.bankRoutingCode,
          iban,
          params.periodStart,
          params.periodEnd,
          r.presentDays,
          fixedPart,
          variablePart,
          "0",
        ].join(",")
      );
    }

    const now = new Date();
    const createdDate = now.toISOString().split("T")[0];
    const createdTime = now.toISOString().substring(11, 16).replace(":", "");
    const currency = params.rows[0]?.currency || "BHD";
    const decimals = ["BHD", "KWD", "OMR"].includes(currency.toUpperCase()) ? 3 : 2;

    lines.push(
      [
        "SCR",
        params.employerId,
        params.bankRoutingCode,
        createdDate,
        createdTime,
        params.payMonth,
        String(params.rows.length),
        totalAmount.toFixed(decimals),
        currency.toUpperCase(),
        "AURA-PAYROLL",
      ].join(",")
    );

    return {
      content: lines.join("\n"),
      filename: `WPS_${params.employerId.replace(/[^A-Za-z0-9]/g, "")}_${params.payMonth}.sif`,
      mimeType: "text/plain; charset=utf-8",
    };
  }

  /**
   * Generates an Indian NEFT/RTGS bulk bank transfer CSV file.
   */
  static generateIndiaNeftCsv(params: {
    companyName: string;
    periodName: string;
    rows: BankExportEmployeeRow[];
  }): { content: string; filename: string; mimeType: string } {
    const header = [
      "Employee Code",
      "Beneficiary Name",
      "Bank Name",
      "Account Number",
      "IFSC Code",
      "Currency",
      "Net Transfer Amount",
      "Narration",
    ];

    const lines = [header.join(",")];
    for (const r of params.rows) {
      const cols = [
        r.employeeCode,
        r.employeeName,
        r.bankName || "",
        r.bankAccountNumber || "",
        r.bankIfsc || "",
        "INR",
        Number(r.netPay || 0).toFixed(2),
        `${params.companyName} Salary ${params.periodName}`,
      ].map(sanitizeCSVCell);
      lines.push(cols.join(","));
    }

    const safePeriod = params.periodName.replace(/[^A-Za-z0-9_-]/g, "_");
    return {
      content: lines.join("\n"),
      filename: `NEFT_Salary_${safePeriod}.csv`,
      mimeType: "text/csv; charset=utf-8",
    };
  }
}
