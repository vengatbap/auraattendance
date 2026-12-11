/**
 * Safe CSV serialization utilities with Excel/LibreOffice formula-injection defense.
 */

export function sanitizeCSVCell(
  value: string | number | boolean | Date | null | undefined
): string {
  if (value === null || value === undefined) return "";
  let str = value instanceof Date ? value.toISOString() : String(value);
  // Neutralize CSV / Excel formula injection even after leading whitespace or control chars
  const trimmedLeading = str.replace(/^[\s\u0000-\u001F]+/, "");
  if (/^[=+\-@\t\r]/.test(trimmedLeading) && !/^-?\d+(\.\d+)?$/.test(trimmedLeading)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export function sanitizeFilename(input: string): string {
  return input.replace(/[^a-zA-Z0-9_-]/g, "");
}

export function convertToCSV(
  data: Record<string, string | number | boolean | Date | null | undefined>[]
): string {
  if (data.length === 0) return "";
  const headers = Object.keys(data[0]);
  const csv = [
    headers.map(sanitizeCSVCell).join(","),
    ...data.map((row) => headers.map((header) => sanitizeCSVCell(row[header])).join(",")),
  ];
  return csv.join("\n");
}
