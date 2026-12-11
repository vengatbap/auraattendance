import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

type CellValue = string | number | boolean | Date | null | undefined;

function safeExcelCell(value: CellValue): string | number | boolean {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "number" || typeof value === "boolean") return value;
  const trimmed = value.replace(/^[\s\u0000-\u001F]+/, "");
  if (/^[=+\-@\t\r]/.test(trimmed) && !/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return `'${value}`;
  }
  return value;
}

function sanitizePdfText(value: unknown): string {
  if (value === null || value === undefined) return "";
  // Standard PDF WinAnsi fonts only support Latin-1 printable characters safely
  return String(value).replace(/[^\x20-\x7E]/g, "?");
}

export async function generateXlsxBuffer(
  sheetName: string,
  rows: Record<string, CellValue>[]
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Aura Attendance V2";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetName.slice(0, 31) || "Report");
  const headers = rows.length > 0 ? Object.keys(rows[0]) : ["Message"];

  sheet.columns = headers.map((header) => ({
    header,
    key: header,
    width: Math.min(Math.max(header.length + 6, 14), 38),
  }));

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1D4ED8" },
  };

  if (rows.length === 0) {
    sheet.addRow({ Message: "No records found for selected filters" });
  } else {
    for (const row of rows) {
      const sanitized: Record<string, string | number | boolean> = {};
      for (const key of headers) {
        sanitized[key] = safeExcelCell(row[key]);
      }
      sheet.addRow(sanitized);
    }
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function generatePdfReportBuffer(params: {
  title: string;
  subtitle: string;
  rows: Record<string, CellValue>[];
}): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 842; // A4 Landscape
  const pageHeight = 595;
  const margin = 36;
  const headers = params.rows.length > 0 ? Object.keys(params.rows[0]).slice(0, 8) : [];
  const colWidth = headers.length > 0 ? (pageWidth - margin * 2) / headers.length : pageWidth - margin * 2;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const drawHeader = () => {
    page.drawText(sanitizePdfText(params.title), {
      x: margin,
      y,
      size: 16,
      font: boldFont,
      color: rgb(0.1, 0.25, 0.65),
    });
    y -= 18;
    page.drawText(sanitizePdfText(params.subtitle), {
      x: margin,
      y,
      size: 9,
      font,
      color: rgb(0.35, 0.35, 0.4),
    });
    y -= 20;

    if (headers.length > 0) {
      page.drawRectangle({
        x: margin,
        y: y - 4,
        width: pageWidth - margin * 2,
        height: 18,
        color: rgb(0.92, 0.94, 0.98),
      });
      headers.forEach((h, idx) => {
        page.drawText(sanitizePdfText(h).slice(0, 18), {
          x: margin + idx * colWidth + 4,
          y: y + 1,
          size: 8,
          font: boldFont,
          color: rgb(0.1, 0.1, 0.15),
        });
      });
      y -= 22;
    }
  };

  drawHeader();

  if (params.rows.length === 0) {
    page.drawText("No records matched the selected filter range.", {
      x: margin,
      y,
      size: 10,
      font,
      color: rgb(0.4, 0.4, 0.45),
    });
  } else {
    for (const row of params.rows) {
      if (y < margin + 24) {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
        drawHeader();
      }
      headers.forEach((h, idx) => {
        const val = sanitizePdfText(row[h]).slice(0, 22);
        page.drawText(val, {
          x: margin + idx * colWidth + 4,
          y,
          size: 8,
          font,
          color: rgb(0.15, 0.15, 0.2),
        });
      });
      y -= 15;
    }
  }

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

export async function generatePayslipPdfBuffer(params: {
  companyName: string;
  payslipNumber: string;
  periodStart: string;
  periodEnd: string;
  issuedAt: string;
  employeeName: string;
  employeeCode: string;
  department: string;
  designation: string;
  currency: string;
  basicSalary: string;
  allowanceAmount: string;
  overtimeAmount: string;
  grossPay: string;
  deductionAmount: string;
  unpaidAbsenceAmount: string;
  totalDeductions: string;
  netPay: string;
  presentDays: string;
  paidLeaveDays: string;
  unpaidLeaveDays: string;
  absentDays: string;
}): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 842]); // A4 Portrait
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const margin = 48;
  let y = 790;

  page.drawText(sanitizePdfText(params.companyName.toUpperCase()), {
    x: margin,
    y,
    size: 18,
    font: bold,
    color: rgb(0.08, 0.22, 0.58),
  });
  page.drawText(`PAYSLIP: ${sanitizePdfText(params.payslipNumber)}`, {
    x: 370,
    y,
    size: 10,
    font: bold,
    color: rgb(0.2, 0.2, 0.25),
  });
  y -= 18;
  page.drawText(`Pay Period: ${params.periodStart} to ${params.periodEnd}  |  Issued: ${params.issuedAt}`, {
    x: margin,
    y,
    size: 9,
    font,
    color: rgb(0.4, 0.4, 0.45),
  });

  y -= 26;
  page.drawRectangle({ x: margin, y: y - 62, width: 499, height: 72, color: rgb(0.96, 0.97, 0.99) });
  const drawKV = (x: number, rowY: number, k: string, v: string) => {
    page.drawText(sanitizePdfText(k), { x, y: rowY, size: 9, font: bold, color: rgb(0.3, 0.3, 0.35) });
    page.drawText(sanitizePdfText(v), { x: x + 95, y: rowY, size: 9, font, color: rgb(0.1, 0.1, 0.15) });
  };
  drawKV(margin + 12, y - 8, "Employee Name:", params.employeeName);
  drawKV(margin + 270, y - 8, "Present Days:", params.presentDays);
  drawKV(margin + 12, y - 24, "Employee Code:", params.employeeCode);
  drawKV(margin + 270, y - 24, "Paid Leave:", params.paidLeaveDays);
  drawKV(margin + 12, y - 40, "Department:", params.department);
  drawKV(margin + 270, y - 40, "Unpaid Leave:", params.unpaidLeaveDays);
  drawKV(margin + 12, y - 56, "Designation:", params.designation);
  drawKV(margin + 270, y - 56, "Absent Days:", params.absentDays);

  y -= 95;
  const drawMoneyRow = (label: string, amount: string, isBold = false) => {
    page.drawText(sanitizePdfText(label), {
      x: margin + 8,
      y,
      size: 10,
      font: isBold ? bold : font,
      color: rgb(0.1, 0.1, 0.15),
    });
    page.drawText(sanitizePdfText(`${params.currency} ${amount}`), {
      x: 420,
      y,
      size: 10,
      font: isBold ? bold : font,
      color: rgb(0.1, 0.1, 0.15),
    });
    y -= 20;
  };

  page.drawText("EARNINGS", { x: margin, y, size: 11, font: bold, color: rgb(0.08, 0.45, 0.25) });
  y -= 20;
  drawMoneyRow("Basic Salary", params.basicSalary);
  drawMoneyRow("Allowances", params.allowanceAmount);
  drawMoneyRow("Overtime Pay", params.overtimeAmount);
  drawMoneyRow("Gross Earnings", params.grossPay, true);

  y -= 14;
  page.drawText("DEDUCTIONS", { x: margin, y, size: 11, font: bold, color: rgb(0.7, 0.15, 0.15) });
  y -= 20;
  drawMoneyRow("Fixed & Statutory Deductions", params.deductionAmount);
  drawMoneyRow("Unpaid Absence & Unpaid Leave", params.unpaidAbsenceAmount);
  drawMoneyRow("Total Deductions", params.totalDeductions, true);

  y -= 18;
  page.drawRectangle({ x: margin, y: y - 10, width: 499, height: 34, color: rgb(0.08, 0.22, 0.58) });
  page.drawText("NET PAYABLE", { x: margin + 12, y: y + 2, size: 12, font: bold, color: rgb(1, 1, 1) });
  page.drawText(sanitizePdfText(`${params.currency} ${params.netPay}`), {
    x: 405,
    y: y + 2,
    size: 13,
    font: bold,
    color: rgb(1, 1, 1),
  });

  page.drawText("Generated by Aura Attendance V2 Payroll Engine — Computer-generated immutable payslip.", {
    x: margin,
    y: 48,
    size: 8,
    font,
    color: rgb(0.45, 0.45, 0.5),
  });

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}
