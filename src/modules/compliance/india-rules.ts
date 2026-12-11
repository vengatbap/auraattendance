import { MoneyService } from "@/modules/payroll/services/money.service";
import type {
  CountryJurisdictionPack,
  SouthIndiaStateCode,
  StatutoryCalculationInput,
  StatutoryLineItem,
} from "./types";

export const SOUTH_INDIA_STATES: Record<
  SouthIndiaStateCode,
  {
    name: string;
    holidays: Array<{ mmdd: string; name: string }>;
    monthlyProfessionalTax: (monthlyGross: number) => string;
    lwfNote: string;
  }
> = {
  TN: {
    name: "Tamil Nadu",
    holidays: [
      { mmdd: "01-14", name: "Pongal" },
      { mmdd: "04-14", name: "Tamil New Year" },
    ],
    // Tamil Nadu Professional Tax (half-yearly slabs converted to monthly accrual estimate)
    monthlyProfessionalTax(monthlyGross) {
      const halfYearly = monthlyGross * 6;
      if (halfYearly <= 21000) return "0.00";
      if (halfYearly <= 30000) return "22.50"; // ₹135 / 6
      if (halfYearly <= 45000) return "52.50"; // ₹315 / 6
      if (halfYearly <= 60000) return "115.00"; // ₹690 / 6
      if (halfYearly <= 75000) return "170.83"; // ₹1025 / 6
      return "208.33"; // ₹1250 / 6
    },
    lwfNote: "TN Labour Welfare Fund annual deduction (Dec) — verify state board schedule.",
  },
  KL: {
    name: "Kerala",
    holidays: [
      { mmdd: "04-14", name: "Vishu" },
      { mmdd: "11-01", name: "Kerala Piravi" },
    ],
    monthlyProfessionalTax(monthlyGross) {
      const halfYearly = monthlyGross * 6;
      if (halfYearly < 12000) return "0.00";
      if (halfYearly < 18000) return "20.00";
      if (halfYearly < 30000) return "30.00";
      if (halfYearly < 45000) return "50.00";
      if (halfYearly < 60000) return "75.00";
      if (halfYearly < 75000) return "100.00";
      if (halfYearly < 100000) return "125.00";
      if (halfYearly < 125000) return "166.67";
      return "208.33";
    },
    lwfNote: "Kerala Shops & Commercial Establishments LWF applies.",
  },
  KA: {
    name: "Karnataka",
    holidays: [{ mmdd: "11-01", name: "Kannada Rajyotsava" }],
    // Karnataka PT: ₹0 up to ₹24,999/month, ₹200/month for ≥ ₹25,000
    monthlyProfessionalTax(monthlyGross) {
      return monthlyGross >= 25000 ? "200.00" : "0.00";
    },
    lwfNote: "Karnataka LWF annual contribution in December.",
  },
  AP: {
    name: "Andhra Pradesh",
    holidays: [{ mmdd: "01-15", name: "Makara Sankranti" }],
    monthlyProfessionalTax(monthlyGross) {
      if (monthlyGross <= 15000) return "0.00";
      if (monthlyGross <= 20000) return "150.00";
      return "200.00";
    },
    lwfNote: "Andhra Pradesh LWF annual contribution.",
  },
  TS: {
    name: "Telangana",
    holidays: [{ mmdd: "06-02", name: "Telangana Formation Day" }],
    monthlyProfessionalTax(monthlyGross) {
      if (monthlyGross <= 15000) return "0.00";
      if (monthlyGross <= 20000) return "150.00";
      return "200.00";
    },
    lwfNote: "Telangana LWF annual contribution.",
  },
};

export function calcIndiaGratuity(basicSalary: string, yearsOfService: number): string {
  // Payment of Gratuity Act, 1972: eligible at >= 5 years; (15 / 26) * lastBasic * completedYears
  if (yearsOfService < 5) return "0.00";
  const roundedYears = Math.round(yearsOfService);
  return MoneyService.multiplyDivide(basicSalary, 15 * roundedYears, 26, "INR");
}

export const INDIA_COMPLIANCE_PACK: CountryJurisdictionPack = {
  code: "IN",
  name: "India (South India State Packs)",
  region: "SOUTH_INDIA",
  currency: "INR",
  decimalPlaces: 2,
  defaultTimezone: "Asia/Kolkata",
  weekendDays: [0], // Sunday default (configurable to [6, 0])
  standardDailyHours: 8,
  overtimeDayMultiplier: 2.0,
  overtimeNightMultiplier: 2.0,
  overtimeHolidayMultiplier: 2.0,
  annualLeaveMinDays: 15,
  bankExportFormat: "INDIA_NEFT_CSV",
  idDocumentLabel: "PAN (ABCDE1234F) / Aadhaar (12 digits)",
  idPattern: /^([A-Z]{5}\d{4}[A-Z]|\d{12})$/,
  legalReviewStatus: "REQUIRES_LOCAL_COUNSEL_SIGN_OFF",
  statuteReference: "EPF & MP Act 1952, ESI Act 1948, State PT Acts & Payment of Gratuity Act 1972",
  defaultHolidays: [
    { mmdd: "01-26", name: "Republic Day" },
    { mmdd: "05-01", name: "May Day" },
    { mmdd: "08-15", name: "Independence Day" },
    { mmdd: "10-02", name: "Gandhi Jayanti" },
  ],
  calculateStatutory(input: StatutoryCalculationInput) {
    const currency = "INR";
    const items: StatutoryLineItem[] = [];
    const basicNum = Number(input.basicSalary);
    const grossNum = Number(input.grossSalary);

    // 1. EPF: 12% employee / 12% employer capped at ₹15,000 statutory wage ceiling
    const epfBase = basicNum > 15000 ? "15000.00" : MoneyService.normalize(input.basicSalary, currency);
    items.push({
      code: "IN_EPF",
      label: "EPF Provident Fund (12% capped at ₹15,000)",
      employeeAmount: MoneyService.multiply(epfBase, 0.12, currency),
      employerAmount: MoneyService.multiply(epfBase, 0.12, currency),
      statuteReference: "EPF & MP Act 1952",
    });

    // 2. ESIC: applicable if monthly gross <= ₹21,000 (0.75% employee / 3.25% employer)
    if (grossNum > 0 && grossNum <= 21000) {
      items.push({
        code: "IN_ESIC",
        label: "ESIC Health Insurance (Gross ≤ ₹21,000)",
        employeeAmount: MoneyService.multiply(input.grossSalary, 0.0075, currency),
        employerAmount: MoneyService.multiply(input.grossSalary, 0.0325, currency),
        statuteReference: "ESI Act 1948",
      });
    }

    // 3. State Professional Tax (PT)
    const stateCode: SouthIndiaStateCode = input.regionState ?? "TN";
    const statePack = SOUTH_INDIA_STATES[stateCode] ?? SOUTH_INDIA_STATES.TN;
    const ptAmount = statePack.monthlyProfessionalTax(grossNum);
    if (Number(ptAmount) > 0) {
      items.push({
        code: `IN_PT_${stateCode}`,
        label: `Professional Tax (${statePack.name})`,
        employeeAmount: ptAmount,
        employerAmount: "0.00",
        statuteReference: `${statePack.name} Tax on Professions, Trades, Callings & Employments Act`,
      });
    }

    let totalEmp = "0.00";
    let totalEr = "0.00";
    for (const item of items) {
      totalEmp = MoneyService.add(totalEmp, item.employeeAmount, currency);
      totalEr = MoneyService.add(totalEr, item.employerAmount, currency);
    }

    const gratuity = calcIndiaGratuity(input.basicSalary, input.yearsOfService ?? 0);

    return {
      countryCode: "IN",
      regionState: stateCode,
      currency,
      items,
      totalEmployeeStatutoryDeduction: totalEmp,
      totalEmployerStatutoryContribution: totalEr,
      estimatedGratuityOrEosb: gratuity,
      legalReviewStatus: "REQUIRES_LOCAL_COUNSEL_SIGN_OFF",
      notes: [
        `Applied ${statePack.name} (${stateCode}) Professional Tax slab.`,
        statePack.lwfNote,
        "Verify Income Tax (TDS) regime elections and EDLI/admin charges with Indian CA/payroll counsel.",
      ],
    };
  },
};
