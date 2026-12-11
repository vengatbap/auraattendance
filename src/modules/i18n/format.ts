import { getCurrencyScale } from "@/modules/payroll/services/money.service";
import type { SupportedLocale } from "./translations";

const LOCALE_TO_BCP47: Record<SupportedLocale, string> = {
  en: "en-US",
  ar: "ar-BH",
  ta: "ta-IN",
  ml: "ml-IN",
  kn: "kn-IN",
  te: "te-IN",
};

export function formatLocalizedDate(
  input: Date | string | null | undefined,
  options: { locale?: SupportedLocale; timezone?: string; includeTime?: boolean } = {}
): string {
  if (!input) return "—";
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return "—";

  const bcp47 = LOCALE_TO_BCP47[options.locale ?? "en"] ?? "en-US";
  try {
    return new Intl.DateTimeFormat(bcp47, {
      timeZone: options.timezone || "UTC",
      year: "numeric",
      month: "short",
      day: "2-digit",
      ...(options.includeTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
    }).format(date);
  } catch {
    return date.toISOString().split("T")[0];
  }
}

export function formatHijriDate(
  input: Date | string | null | undefined,
  locale: SupportedLocale = "ar",
  timezone = "Asia/Bahrain"
): string {
  if (!input) return "—";
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return "—";

  try {
    return new Intl.DateTimeFormat(`${locale === "ar" ? "ar-SA" : "en-US"}-u-ca-islamic-umalqura`, {
      timeZone: timezone,
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(date);
  } catch {
    return formatLocalizedDate(date, { locale, timezone });
  }
}

export function formatLocalizedCurrency(
  amount: string | number | null | undefined,
  currency: string = "USD",
  locale: SupportedLocale = "en"
): string {
  const code = (currency || "USD").toUpperCase();
  const scale = getCurrencyScale(code);
  const numeric = typeof amount === "number" ? amount : Number(amount ?? 0);
  if (!Number.isFinite(numeric)) {
    return `${code} 0${scale > 0 ? "." + "0".repeat(scale) : ""}`;
  }

  // Use Indian numbering system (lakh/crore grouping) for INR
  const bcp47 = code === "INR" ? "en-IN" : LOCALE_TO_BCP47[locale] ?? "en-US";
  try {
    return new Intl.NumberFormat(bcp47, {
      style: "currency",
      currency: code,
      minimumFractionDigits: scale,
      maximumFractionDigits: scale,
    }).format(numeric);
  } catch {
    return `${code} ${numeric.toFixed(scale)}`;
  }
}
