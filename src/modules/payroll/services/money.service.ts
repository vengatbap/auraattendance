/**
 * Currency-aware Authoritative MoneyService for Aura Payroll.
 * Uses exact integer arithmetic (BigInt) scaled to currency minor units:
 * - 3 decimal places: BHD, KWD, OMR, JOD, TND
 * - 0 decimal places: JPY, KRW
 * - 2 decimal places: INR, SAR, AED, QAR, USD, EUR, GBP (default)
 */

const THREE_DECIMAL_CURRENCIES = new Set(["BHD", "KWD", "OMR", "JOD", "TND"]);
const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW"]);

export function getCurrencyScale(currency?: string): number {
  const code = (currency || "USD").toUpperCase();
  if (THREE_DECIMAL_CURRENCIES.has(code)) return 3;
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return 0;
  return 2;
}

export function formatMoneyDisplay(amount: string | number | null | undefined, currency: string = "USD"): string {
  const scale = getCurrencyScale(currency);
  const numeric = typeof amount === "number" ? amount : Number(amount || 0);
  if (!Number.isFinite(numeric)) return `${currency.toUpperCase()} 0${scale > 0 ? "." + "0".repeat(scale) : ""}`;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
      minimumFractionDigits: scale,
      maximumFractionDigits: scale,
    }).format(numeric);
  } catch {
    return `${currency.toUpperCase()} ${numeric.toFixed(scale)}`;
  }
}

export class MoneyService {
  static getScale(currency?: string): number {
    return getCurrencyScale(currency);
  }

  private static toMinorUnits(amount: string, scale: number): bigint {
    if (!amount) return BigInt(0);

    const cleanAmount = amount.replace(/,/g, "").trim();
    const isNegative = cleanAmount.startsWith("-");
    const numStr = isNegative ? cleanAmount.substring(1) : cleanAmount;

    const regex = scale === 0 ? /^\d+(\.0+)?$/ : new RegExp(`^\\d+(\\.\\d{1,${scale}})?$`);
    if (!regex.test(numStr)) {
      // Allow trailing zeros beyond scale (e.g., DB numeric(18,4) returning "125.5000" for 2/3-dec currency)
      if (/^\d+(\.\d+)?$/.test(numStr)) {
        const [w, f = ""] = numStr.split(".");
        const extra = f.substring(scale);
        if (/^0*$/.test(extra)) {
          const trimmedFrac = f.substring(0, scale).padEnd(scale, "0");
          const units = BigInt(w + trimmedFrac);
          return isNegative ? -units : units;
        }
      }
      throw new Error(`Invalid money format for ${scale}-decimal currency: ${amount}`);
    }

    const [whole, fraction = ""] = numStr.split(".");
    const paddedFraction = scale === 0 ? "" : fraction.substring(0, scale).padEnd(scale, "0");
    const units = BigInt(whole + paddedFraction);
    return isNegative ? -units : units;
  }

  private static fromMinorUnits(units: bigint, scale: number): string {
    const isNegative = units < BigInt(0);
    const absUnits = isNegative ? -units : units;

    if (scale === 0) {
      return `${isNegative ? "-" : ""}${absUnits.toString()}`;
    }

    const str = absUnits.toString().padStart(scale + 1, "0");
    const whole = str.substring(0, str.length - scale);
    const fraction = str.substring(str.length - scale);
    return `${isNegative ? "-" : ""}${whole}.${fraction}`;
  }

  private static parseScaledDecimal(value: number | string, precision = 6): bigint {
    const str = String(value).trim();
    if (!/^-?\d+(\.\d+)?$/.test(str)) {
      throw new Error(`Invalid decimal operand: ${value}`);
    }
    const isNegative = str.startsWith("-");
    const absStr = isNegative ? str.substring(1) : str;
    const [whole, frac = ""] = absStr.split(".");
    const paddedFrac = frac.padEnd(precision, "0").substring(0, precision);
    const result = BigInt(whole + paddedFrac);
    return isNegative ? -result : result;
  }

  static normalize(amount: string, currency?: string): string {
    const scale = getCurrencyScale(currency);
    return this.fromMinorUnits(this.toMinorUnits(amount, scale), scale);
  }

  static add(a: string, b: string, currency?: string): string {
    const scale = getCurrencyScale(currency);
    const sum = this.toMinorUnits(a, scale) + this.toMinorUnits(b, scale);
    return this.fromMinorUnits(sum, scale);
  }

  static subtract(a: string, b: string, currency?: string): string {
    const scale = getCurrencyScale(currency);
    const diff = this.toMinorUnits(a, scale) - this.toMinorUnits(b, scale);
    return this.fromMinorUnits(diff, scale);
  }

  static isGreaterThanZero(amount: string, currency?: string): boolean {
    const scale = getCurrencyScale(currency);
    return this.toMinorUnits(amount, scale) > BigInt(0);
  }

  static multiply(money: string, multiplier: number | string, currency?: string): string {
    const scale = getCurrencyScale(currency);
    const units = this.toMinorUnits(money, scale);
    const MULTIPLIER_SCALE = BigInt(1_000_000);
    const mBig = this.parseScaledDecimal(multiplier, 6);

    const product = units * mBig;
    const isNegative = product < BigInt(0);
    const absProduct = isNegative ? -product : product;

    const halfScale = MULTIPLIER_SCALE / BigInt(2);
    const roundedAbs = (absProduct + halfScale) / MULTIPLIER_SCALE;
    return this.fromMinorUnits(isNegative ? -roundedAbs : roundedAbs, scale);
  }

  static divide(money: string, divisor: number | string, currency?: string): string {
    const scale = getCurrencyScale(currency);
    const units = this.toMinorUnits(money, scale);
    const DIVISOR_SCALE = BigInt(1_000_000);
    const dBig = this.parseScaledDecimal(divisor, 6);

    if (dBig === BigInt(0)) {
      throw new Error("Division by zero");
    }

    const scaledDividend = units * DIVISOR_SCALE;
    const isNegative = (scaledDividend < BigInt(0)) !== (dBig < BigInt(0));
    const absDividend = scaledDividend < BigInt(0) ? -scaledDividend : scaledDividend;
    const absDivisor = dBig < BigInt(0) ? -dBig : dBig;

    const halfDivisor = absDivisor / BigInt(2);
    const roundedAbs = (absDividend + halfDivisor) / absDivisor;
    return this.fromMinorUnits(isNegative ? -roundedAbs : roundedAbs, scale);
  }

  /**
   * Computes (money * numerator) / denominator with a single rounding step at the end
   * to prevent intermediate daily-rate rounding drift (e.g. 1000 * 30 / 30 === 1000.00).
   */
  static multiplyDivide(
    money: string,
    numerator: number | string,
    denominator: number | string,
    currency?: string
  ): string {
    const scale = getCurrencyScale(currency);
    const units = this.toMinorUnits(money, scale);
    const nBig = this.parseScaledDecimal(numerator, 6);
    const dBig = this.parseScaledDecimal(denominator, 6);

    if (dBig === BigInt(0)) {
      throw new Error("Division by zero");
    }

    const product = units * nBig;
    const isNegative = (product < BigInt(0)) !== (dBig < BigInt(0));
    const absProduct = product < BigInt(0) ? -product : product;
    const absDivisor = dBig < BigInt(0) ? -dBig : dBig;

    const halfDivisor = absDivisor / BigInt(2);
    const roundedAbs = (absProduct + halfDivisor) / absDivisor;
    return this.fromMinorUnits(isNegative ? -roundedAbs : roundedAbs, scale);
  }

  static zero(currency?: string): string {
    return this.fromMinorUnits(BigInt(0), getCurrencyScale(currency));
  }
}
