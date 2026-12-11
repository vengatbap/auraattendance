export type JurisdictionCode = "BH" | "SA" | "AE" | "QA" | "KW" | "OM" | "IN";
export type SouthIndiaStateCode = "TN" | "KL" | "KA" | "AP" | "TS";

export interface StatutoryLineItem {
  code: string;
  label: string;
  employeeAmount: string;
  employerAmount: string;
  statuteReference: string;
}

export interface StatutoryCalculationInput {
  countryCode: JurisdictionCode;
  regionState?: SouthIndiaStateCode | null;
  nationality: "citizen" | "expat";
  basicSalary: string;
  grossSalary: string;
  currency?: string;
  yearsOfService?: number;
  terminationReason?: "resignation" | "termination" | "end_of_contract";
}

export interface StatutoryCalculationResult {
  countryCode: JurisdictionCode;
  regionState?: SouthIndiaStateCode | null;
  currency: string;
  items: StatutoryLineItem[];
  totalEmployeeStatutoryDeduction: string;
  totalEmployerStatutoryContribution: string;
  estimatedGratuityOrEosb: string;
  legalReviewStatus: "REQUIRES_LOCAL_COUNSEL_SIGN_OFF";
  notes: string[];
}

export interface CountryJurisdictionPack {
  code: JurisdictionCode;
  name: string;
  region: "GCC" | "SOUTH_INDIA";
  currency: string;
  decimalPlaces: number;
  defaultTimezone: string;
  weekendDays: number[]; // 0=Sun..6=Sat
  standardDailyHours: number;
  ramadanDailyHours?: number;
  overtimeDayMultiplier: number;
  overtimeNightMultiplier: number;
  overtimeHolidayMultiplier: number;
  annualLeaveMinDays: number;
  bankExportFormat: "WPS_SIF" | "INDIA_NEFT_CSV";
  idDocumentLabel: string;
  idPattern: RegExp;
  legalReviewStatus: "REQUIRES_LOCAL_COUNSEL_SIGN_OFF";
  statuteReference: string;
  defaultHolidays: Array<{ mmdd: string; name: string }>;
  calculateStatutory: (input: StatutoryCalculationInput) => StatutoryCalculationResult;
}
