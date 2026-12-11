import { MoneyService } from "@/modules/payroll/services/money.service";
import type {
  CountryJurisdictionPack,
  StatutoryCalculationInput,
  StatutoryCalculationResult,
  StatutoryLineItem,
} from "./types";

function calcBahrainEOSB(basicSalary: string, yearsOfService: number, currency: string): string {
  if (yearsOfService <= 0) return MoneyService.zero(currency);
  // Bahrain Labour Law No. 36/2012 Art. 116: 15 days/yr for first 3 years, 30 days/yr thereafter (30-day month basis)
  const firstTierYears = Math.min(yearsOfService, 3);
  const secondTierYears = Math.max(0, yearsOfService - 3);
  const daysEntitled = firstTierYears * 15 + secondTierYears * 30;
  return MoneyService.multiplyDivide(basicSalary, daysEntitled, 30, currency);
}

function calcSaudiEOSB(
  grossSalary: string,
  yearsOfService: number,
  reason: StatutoryCalculationInput["terminationReason"],
  currency: string
): string {
  if (yearsOfService <= 0) return MoneyService.zero(currency);
  // Saudi Labor Law Art. 84 & 85: 0.5 month/yr for yrs 1-5, 1 month/yr after; resignation proration
  const firstTier = Math.min(yearsOfService, 5) * 0.5;
  const secondTier = Math.max(0, yearsOfService - 5) * 1.0;
  let fullAward = MoneyService.multiply(grossSalary, firstTier + secondTier, currency);
  if (reason === "resignation") {
    if (yearsOfService < 2) return MoneyService.zero(currency);
    if (yearsOfService < 5) fullAward = MoneyService.divide(fullAward, 3, currency);
    else if (yearsOfService < 10) fullAward = MoneyService.multiplyDivide(fullAward, 2, 3, currency);
  }
  return fullAward;
}

function calcUaeEOSB(basicSalary: string, yearsOfService: number, currency: string): string {
  if (yearsOfService < 1) return MoneyService.zero(currency);
  // UAE Federal Decree-Law No. 33/2021 Art. 51: 21 days/yr yrs 1-5, 30 days/yr after, capped at 2 years basic
  const firstTier = Math.min(yearsOfService, 5) * 21;
  const secondTier = Math.max(0, yearsOfService - 5) * 30;
  const uncapped = MoneyService.multiplyDivide(basicSalary, firstTier + secondTier, 30, currency);
  const cap = MoneyService.multiply(basicSalary, 24, currency);
  return Number(uncapped) > Number(cap) ? cap : uncapped;
}

function calcStandardGccEOSB(
  basicSalary: string,
  yearsOfService: number,
  daysPerYearFirst5: number,
  daysPerYearAfter5: number,
  currency: string
): string {
  if (yearsOfService < 1) return MoneyService.zero(currency);
  const firstTier = Math.min(yearsOfService, 5) * daysPerYearFirst5;
  const secondTier = Math.max(0, yearsOfService - 5) * daysPerYearAfter5;
  return MoneyService.multiplyDivide(basicSalary, firstTier + secondTier, 30, currency);
}

function buildResult(
  input: StatutoryCalculationInput,
  currency: string,
  items: StatutoryLineItem[],
  eosb: string,
  notes: string[]
): StatutoryCalculationResult {
  let totalEmp = MoneyService.zero(currency);
  let totalEr = MoneyService.zero(currency);
  for (const item of items) {
    totalEmp = MoneyService.add(totalEmp, item.employeeAmount, currency);
    totalEr = MoneyService.add(totalEr, item.employerAmount, currency);
  }
  return {
    countryCode: input.countryCode,
    currency,
    items,
    totalEmployeeStatutoryDeduction: totalEmp,
    totalEmployerStatutoryContribution: totalEr,
    estimatedGratuityOrEosb: eosb,
    legalReviewStatus: "REQUIRES_LOCAL_COUNSEL_SIGN_OFF",
    notes,
  };
}

export const GCC_COMPLIANCE_PACKS: Record<"BH" | "SA" | "AE" | "QA" | "KW" | "OM", CountryJurisdictionPack> = {
  BH: {
    code: "BH",
    name: "Bahrain",
    region: "GCC",
    currency: "BHD",
    decimalPlaces: 3,
    defaultTimezone: "Asia/Bahrain",
    weekendDays: [5, 6], // Friday, Saturday
    standardDailyHours: 8,
    ramadanDailyHours: 6,
    overtimeDayMultiplier: 1.25,
    overtimeNightMultiplier: 1.5,
    overtimeHolidayMultiplier: 1.5,
    annualLeaveMinDays: 30,
    bankExportFormat: "WPS_SIF",
    idDocumentLabel: "CPR (9 digits)",
    idPattern: /^\d{9}$/,
    legalReviewStatus: "REQUIRES_LOCAL_COUNSEL_SIGN_OFF",
    statuteReference: "Bahrain Labour Law No. 36 of 2012 & SIO Social Insurance Law",
    defaultHolidays: [
      { mmdd: "01-01", name: "New Year's Day" },
      { mmdd: "05-01", name: "Labour Day" },
      { mmdd: "12-16", name: "Bahrain National Day" },
      { mmdd: "12-17", name: "Bahrain National Day (Day 2)" },
    ],
    calculateStatutory(input) {
      const currency = "BHD";
      const items: StatutoryLineItem[] = [];
      if (input.nationality === "citizen") {
        // SIO Pension (8% employee / 15% employer) + Unemployment (1% employee / 1% employer)
        items.push({
          code: "BH_SIO_PENSION",
          label: "SIO Social Insurance (Bahraini)",
          employeeAmount: MoneyService.multiply(input.basicSalary, 0.08, currency),
          employerAmount: MoneyService.multiply(input.basicSalary, 0.15, currency),
          statuteReference: "SIO Pension Law (Bahraini Citizens)",
        });
        items.push({
          code: "BH_UNEMPLOYMENT",
          label: "Unemployment Insurance (1%)",
          employeeAmount: MoneyService.multiply(input.basicSalary, 0.01, currency),
          employerAmount: MoneyService.multiply(input.basicSalary, 0.01, currency),
          statuteReference: "Decree-Law No. 78/2006",
        });
      } else {
        // Expat: 1% Unemployment employee, 3% Employment Injuries employer
        items.push({
          code: "BH_SIO_EXPAT",
          label: "SIO Expat Unemployment / Injury",
          employeeAmount: MoneyService.multiply(input.basicSalary, 0.01, currency),
          employerAmount: MoneyService.multiply(input.basicSalary, 0.03, currency),
          statuteReference: "SIO Expat Contribution Schedule",
        });
      }
      const eosb =
        input.nationality === "expat"
          ? calcBahrainEOSB(input.basicSalary, input.yearsOfService ?? 0, currency)
          : MoneyService.zero(currency);
      return buildResult(input, currency, items, eosb, [
        "BHD 3-decimal fil arithmetic applied.",
        "Confirm SIO wage ceiling and annual pension tier updates with Bahrain payroll counsel.",
      ]);
    },
  },
  SA: {
    code: "SA",
    name: "Saudi Arabia",
    region: "GCC",
    currency: "SAR",
    decimalPlaces: 2,
    defaultTimezone: "Asia/Riyadh",
    weekendDays: [5, 6],
    standardDailyHours: 8,
    ramadanDailyHours: 6,
    overtimeDayMultiplier: 1.5,
    overtimeNightMultiplier: 1.5,
    overtimeHolidayMultiplier: 1.5,
    annualLeaveMinDays: 21,
    bankExportFormat: "WPS_SIF",
    idDocumentLabel: "National ID / Iqama (10 digits)",
    idPattern: /^[12]\d{9}$/,
    legalReviewStatus: "REQUIRES_LOCAL_COUNSEL_SIGN_OFF",
    statuteReference: "Saudi Labor Law (Royal Decree M/51) & GOSI Regulations",
    defaultHolidays: [
      { mmdd: "02-22", name: "Saudi Founding Day" },
      { mmdd: "09-23", name: "Saudi National Day" },
    ],
    calculateStatutory(input) {
      const currency = "SAR";
      const items: StatutoryLineItem[] = [];
      if (input.nationality === "citizen") {
        // GOSI Pension + SANED: 9.75% employee, 11.75% employer (capped at SAR 45,000)
        const base = Number(input.grossSalary) > 45000 ? "45000.00" : input.grossSalary;
        items.push({
          code: "SA_GOSI_CITIZEN",
          label: "GOSI Annuity + SANED (Saudi)",
          employeeAmount: MoneyService.multiply(base, 0.0975, currency),
          employerAmount: MoneyService.multiply(base, 0.1175, currency),
          statuteReference: "GOSI Unified Social Insurance Law",
        });
      } else {
        // Non-Saudi: 2% Occupational Hazards employer-only
        const base = Number(input.grossSalary) > 45000 ? "45000.00" : input.grossSalary;
        items.push({
          code: "SA_GOSI_EXPAT",
          label: "GOSI Occupational Hazards (Non-Saudi)",
          employeeAmount: MoneyService.zero(currency),
          employerAmount: MoneyService.multiply(base, 0.02, currency),
          statuteReference: "GOSI Occupational Hazards Branch",
        });
      }
      const eosb = calcSaudiEOSB(input.grossSalary, input.yearsOfService ?? 0, input.terminationReason, currency);
      return buildResult(input, currency, items, eosb, [
        "Verify post-July 2024 new-entrant GOSI phased rate increases for Saudi hires.",
      ]);
    },
  },
  AE: {
    code: "AE",
    name: "United Arab Emirates",
    region: "GCC",
    currency: "AED",
    decimalPlaces: 2,
    defaultTimezone: "Asia/Dubai",
    weekendDays: [6, 0], // Saturday, Sunday
    standardDailyHours: 8,
    ramadanDailyHours: 6,
    overtimeDayMultiplier: 1.25,
    overtimeNightMultiplier: 1.5,
    overtimeHolidayMultiplier: 1.5,
    annualLeaveMinDays: 30,
    bankExportFormat: "WPS_SIF",
    idDocumentLabel: "Emirates ID (784-YYYY-NNNNNNN-C)",
    idPattern: /^784-?\d{4}-?\d{7}-?\d$/,
    legalReviewStatus: "REQUIRES_LOCAL_COUNSEL_SIGN_OFF",
    statuteReference: "UAE Federal Decree-Law No. 33 of 2021 & GPSSA",
    defaultHolidays: [
      { mmdd: "01-01", name: "New Year's Day" },
      { mmdd: "12-02", name: "UAE National Day" },
      { mmdd: "12-03", name: "UAE National Day (Day 2)" },
    ],
    calculateStatutory(input) {
      const currency = "AED";
      const items: StatutoryLineItem[] = [];
      if (input.nationality === "citizen") {
        items.push({
          code: "AE_GPSSA",
          label: "GPSSA Pension (UAE National)",
          employeeAmount: MoneyService.multiply(input.grossSalary, 0.05, currency),
          employerAmount: MoneyService.multiply(input.grossSalary, 0.125, currency),
          statuteReference: "GPSSA Federal Law (confirm Abu Dhabi vs Federal rates)",
        });
      }
      const eosb =
        input.nationality === "expat"
          ? calcUaeEOSB(input.basicSalary, input.yearsOfService ?? 0, currency)
          : MoneyService.zero(currency);
      return buildResult(input, currency, items, eosb, [
        "Verify ILOE subscription status and DIFC/ADGM free-zone DEWS rules where applicable.",
      ]);
    },
  },
  QA: {
    code: "QA",
    name: "Qatar",
    region: "GCC",
    currency: "QAR",
    decimalPlaces: 2,
    defaultTimezone: "Asia/Qatar",
    weekendDays: [5, 6],
    standardDailyHours: 8,
    ramadanDailyHours: 6,
    overtimeDayMultiplier: 1.25,
    overtimeNightMultiplier: 1.5,
    overtimeHolidayMultiplier: 1.5,
    annualLeaveMinDays: 21,
    bankExportFormat: "WPS_SIF",
    idDocumentLabel: "Qatar ID / QID (11 digits)",
    idPattern: /^\d{11}$/,
    legalReviewStatus: "REQUIRES_LOCAL_COUNSEL_SIGN_OFF",
    statuteReference: "Qatar Labour Law No. 14 of 2004 & GRSIA Law No. 1/2022",
    defaultHolidays: [{ mmdd: "12-18", name: "Qatar National Day" }],
    calculateStatutory(input) {
      const currency = "QAR";
      const items: StatutoryLineItem[] = [];
      if (input.nationality === "citizen") {
        items.push({
          code: "QA_GRSIA",
          label: "GRSIA Social Insurance (Qatari)",
          employeeAmount: MoneyService.multiply(input.basicSalary, 0.07, currency),
          employerAmount: MoneyService.multiply(input.basicSalary, 0.14, currency),
          statuteReference: "Qatar Social Insurance Law No. 1 of 2022",
        });
      }
      const eosb =
        input.nationality === "expat"
          ? calcStandardGccEOSB(input.basicSalary, input.yearsOfService ?? 0, 21, 21, currency)
          : MoneyService.zero(currency);
      return buildResult(input, currency, items, eosb, ["Minimum 3 weeks basic salary per year of service for expat EOSB."]);
    },
  },
  KW: {
    code: "KW",
    name: "Kuwait",
    region: "GCC",
    currency: "KWD",
    decimalPlaces: 3,
    defaultTimezone: "Asia/Kuwait",
    weekendDays: [5, 6],
    standardDailyHours: 8,
    ramadanDailyHours: 6,
    overtimeDayMultiplier: 1.25,
    overtimeNightMultiplier: 1.5,
    overtimeHolidayMultiplier: 2.0,
    annualLeaveMinDays: 30,
    bankExportFormat: "WPS_SIF",
    idDocumentLabel: "Civil ID (12 digits)",
    idPattern: /^\d{12}$/,
    legalReviewStatus: "REQUIRES_LOCAL_COUNSEL_SIGN_OFF",
    statuteReference: "Kuwait Private Sector Labour Law No. 6 of 2010 & PIFSS",
    defaultHolidays: [
      { mmdd: "02-25", name: "Kuwait National Day" },
      { mmdd: "02-26", name: "Kuwait Liberation Day" },
    ],
    calculateStatutory(input) {
      const currency = "KWD";
      const items: StatutoryLineItem[] = [];
      if (input.nationality === "citizen") {
        const capped = Number(input.grossSalary) > 2750 ? "2750.000" : input.grossSalary;
        items.push({
          code: "KW_PIFSS",
          label: "PIFSS Social Security (Kuwaiti)",
          employeeAmount: MoneyService.multiply(capped, 0.105, currency),
          employerAmount: MoneyService.multiply(capped, 0.115, currency),
          statuteReference: "PIFSS Law (Basic + Supplementary ceiling KWD 2,750)",
        });
      }
      const eosb =
        input.nationality === "expat"
          ? calcStandardGccEOSB(input.basicSalary, input.yearsOfService ?? 0, 15, 30, currency)
          : MoneyService.zero(currency);
      return buildResult(input, currency, items, eosb, ["KWD 3-decimal fils arithmetic applied."]);
    },
  },
  OM: {
    code: "OM",
    name: "Oman",
    region: "GCC",
    currency: "OMR",
    decimalPlaces: 3,
    defaultTimezone: "Asia/Muscat",
    weekendDays: [5, 6],
    standardDailyHours: 8,
    ramadanDailyHours: 6,
    overtimeDayMultiplier: 1.25,
    overtimeNightMultiplier: 1.5,
    overtimeHolidayMultiplier: 2.0,
    annualLeaveMinDays: 30,
    bankExportFormat: "WPS_SIF",
    idDocumentLabel: "Civil / Resident ID (8-9 digits)",
    idPattern: /^\d{8,9}$/,
    legalReviewStatus: "REQUIRES_LOCAL_COUNSEL_SIGN_OFF",
    statuteReference: "Oman Labour Law (RD 53/2023) & Social Protection Law (RD 52/2023)",
    defaultHolidays: [{ mmdd: "11-18", name: "Oman National Day" }],
    calculateStatutory(input) {
      const currency = "OMR";
      const items: StatutoryLineItem[] = [];
      if (input.nationality === "citizen") {
        items.push({
          code: "OM_SPF_CITIZEN",
          label: "SPF Social Protection (Omani)",
          employeeAmount: MoneyService.multiply(input.grossSalary, 0.085, currency),
          employerAmount: MoneyService.multiply(input.grossSalary, 0.125, currency),
          statuteReference: "Oman Social Protection Fund (RD 52/2023)",
        });
      } else {
        items.push({
          code: "OM_SPF_EXPAT_MATERNITY",
          label: "SPF Maternity & Work Injury (Expat)",
          employeeAmount: MoneyService.zero(currency),
          employerAmount: MoneyService.multiply(input.grossSalary, 0.01, currency),
          statuteReference: "Oman Social Protection Fund Expat Rules",
        });
      }
      const eosb =
        input.nationality === "expat"
          ? calcStandardGccEOSB(input.basicSalary, input.yearsOfService ?? 0, 15, 30, currency)
          : MoneyService.zero(currency);
      return buildResult(input, currency, items, eosb, ["OMR 3-decimal baisa arithmetic applied."]);
    },
  },
};
