import { z } from "zod";
import { getCurrencyScale } from "./services/money.service";

const decimalAmountSchema = z
  .string()
  .regex(/^\d+(\.\d{1,3})?$/, "Amount must be a valid decimal number (up to 3 decimal places)");

export const allowanceSchema = z.object({
  name: z.string().min(1, "Allowance name is required").max(100),
  amount: decimalAmountSchema,
  taxable: z.boolean().optional(),
});

export const deductionSchema = z.object({
  name: z.string().min(1, "Deduction name is required").max(100),
  amount: decimalAmountSchema,
  taxable: z.boolean().optional(),
});

function hasValidCurrencyDecimals(amount: string, currency: string): boolean {
  const scale = getCurrencyScale(currency);
  const parts = amount.split(".");
  if (parts.length === 1) return true;
  return parts[1].length <= scale;
}

export const salarySettingInsertSchema = z
  .object({
    employeeId: z.string().uuid(),
    currency: z.string().length(3).toUpperCase(),
    payFrequency: z.string().min(1),
    basicSalary: decimalAmountSchema,
    overtimeRate: decimalAmountSchema.default("0"),
    workingDaysPerPeriod: z.string().regex(/^\d+(\.\d{1,2})?$/, "Must be a valid decimal").default("22"),
    workingHoursPerDay: z.string().regex(/^\d+(\.\d{1,2})?$/, "Must be a valid decimal").default("8"),
    fixedAllowances: z.array(allowanceSchema).default([]),
    fixedDeductions: z.array(deductionSchema).default([]),
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format YYYY-MM-DD"),
    effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format YYYY-MM-DD").optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.effectiveTo && data.effectiveFrom > data.effectiveTo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["effectiveTo"],
        message: "effectiveTo must be on or after effectiveFrom",
      });
    }
    if (!hasValidCurrencyDecimals(data.basicSalary, data.currency)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["basicSalary"],
        message: `Basic salary exceeds allowed decimal precision for ${data.currency}`,
      });
    }
    if (!hasValidCurrencyDecimals(data.overtimeRate, data.currency)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["overtimeRate"],
        message: `Overtime rate exceeds allowed decimal precision for ${data.currency}`,
      });
    }
  });

export const payrollPeriodInsertSchema = z
  .object({
    name: z.string().min(1).max(255),
    periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format YYYY-MM-DD"),
    periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format YYYY-MM-DD"),
  })
  .refine((data) => data.periodStart <= data.periodEnd, {
    message: "periodStart must be on or before periodEnd",
    path: ["periodEnd"],
  });
