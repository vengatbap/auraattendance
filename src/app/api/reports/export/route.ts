import { NextRequest, NextResponse } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { FeatureService, FeatureRegistry } from "@/lib/features";
import { handleApiError, invalidUuidResponse, isValidUuid } from "@/lib/api-helpers";
import { ReportRepository } from "@/modules/reports/repository/report.repository";
import { MoneyService } from "@/modules/payroll/services/money.service";
import { AuditService } from "@/modules/audit/service/audit.service";
import { isAllowed } from "@/lib/rate-limit";
import { convertToCSV, sanitizeFilename } from "@/lib/csv";
import {
  generatePdfReportBuffer,
  generateXlsxBuffer,
} from "@/modules/reports/service/export-generator.service";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 366;

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    const orgId = getTenantId(session);
    if (!session || !orgId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }

    if (PermissionService.cannot(session, "report.export")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    if (!isAllowed(`report_export:${session.userId}`, 20, 60 * 1000)) {
      return createApiResponse({
        success: false,
        message: "Too many export requests. Please wait a minute.",
        status: 429,
      });
    }

    const isFeatureEnabled = await FeatureService.isEnabled(orgId, FeatureRegistry.REPORTS);
    if (!isFeatureEnabled) {
      return createApiResponse({
        success: false,
        message: "Forbidden: reports feature is disabled for this organization",
        status: 403,
      });
    }

    const domain = req.nextUrl.searchParams.get("domain");
    const startDate = req.nextUrl.searchParams.get("startDate");
    const endDate = req.nextUrl.searchParams.get("endDate");
    const siteId = req.nextUrl.searchParams.get("siteId");
    const employeeId = req.nextUrl.searchParams.get("employeeId");

    if (!startDate || !endDate || !ISO_DATE_RE.test(startDate) || !ISO_DATE_RE.test(endDate)) {
      return createApiResponse({
        success: false,
        message: "Valid startDate and endDate (YYYY-MM-DD) are required",
        status: 400,
      });
    }
    if (startDate > endDate) {
      return createApiResponse({
        success: false,
        message: "startDate must be on or before endDate",
        status: 400,
      });
    }
    const diffDays =
      (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) /
      (1000 * 60 * 60 * 24);
    if (diffDays > MAX_RANGE_DAYS) {
      return createApiResponse({
        success: false,
        message: `Export date range cannot exceed ${MAX_RANGE_DAYS} days`,
        status: 400,
      });
    }

    if (siteId && !isValidUuid(siteId)) return invalidUuidResponse("siteId");
    if (employeeId && !isValidUuid(employeeId)) return invalidUuidResponse("employeeId");

    // Enforce granular domain-specific RBAC (prevents manager privilege escalation into payroll/payslips)
    if (domain === "attendance" && PermissionService.cannot(session, "attendance.read")) {
      return createApiResponse({ success: false, message: "Forbidden: attendance.read required", status: 403 });
    }
    if (domain === "leave" && PermissionService.cannot(session, "leave.read")) {
      return createApiResponse({ success: false, message: "Forbidden: leave.read required", status: 403 });
    }
    if (
      (domain === "payroll_detail" || domain === "payroll_summary") &&
      PermissionService.cannot(session, "payroll.export")
    ) {
      return createApiResponse({ success: false, message: "Forbidden: payroll.export required", status: 403 });
    }
    if (domain === "payslip" && PermissionService.cannot(session, "payroll.payslip.read")) {
      return createApiResponse({ success: false, message: "Forbidden: payroll.payslip.read required", status: 403 });
    }

    let data: Record<string, string | number | boolean | Date | null | undefined>[] = [];
    let filename = "export";

    if (domain === "attendance") {
      const logs = await ReportRepository.getAttendanceExportRows(orgId, startDate, endDate, {
        siteId,
        employeeId,
      });
      data = logs.map((log) => ({
        Employee: log.employeeName,
        "Employee Code": log.employeeCode,
        Date: log.date,
        Status: log.status,
        "Check In (UTC)": log.checkInTime ? new Date(log.checkInTime).toISOString() : "",
        "Check Out (UTC)": log.checkOutTime ? new Date(log.checkOutTime).toISOString() : "",
        Site: log.siteName || "",
      }));
      filename = `attendance-${startDate}-to-${endDate}`;
    } else if (domain === "leave") {
      const leaves = await ReportRepository.getLeaveExportRows(orgId, startDate, endDate, {
        employeeId,
      });
      data = leaves.map((lv) => ({
        Employee: lv.employeeName,
        "Employee Code": lv.employeeCode,
        "Leave Type": lv.leaveType,
        "Start Date": lv.startDate,
        "End Date": lv.endDate,
        Days: lv.requestedDays,
        Status: lv.status,
      }));
      filename = `leaves-${startDate}-to-${endDate}`;
    } else if (domain === "payroll_detail") {
      const payroll = await ReportRepository.getPayrollDetailExportRows(orgId, startDate, endDate, {
        employeeId,
      });
      data = payroll.map((pr) => {
        const snapshot = pr.calculationSnapshot as { salary?: { currency?: string } } | null;
        const currency = (snapshot?.salary?.currency || "USD").toUpperCase();
        const totalDeductions = MoneyService.add(
          pr.deductionAmount || "0",
          pr.unpaidAbsenceAmount || "0",
          currency
        );
        return {
          Employee: pr.employeeName,
          "Employee Code": pr.employeeCode,
          Period: pr.periodName,
          Status: pr.runStatus,
          Currency: currency,
          "Basic Salary": MoneyService.normalize(pr.basicSalary, currency),
          "Present Days": pr.presentDays,
          "Absent Days": pr.absentDays,
          Overtime: MoneyService.normalize(pr.overtimeAmount, currency),
          Allowances: MoneyService.normalize(pr.allowanceAmount, currency),
          "Fixed Deductions": MoneyService.normalize(pr.deductionAmount, currency),
          "Unpaid Absence Deduction": MoneyService.normalize(pr.unpaidAbsenceAmount, currency),
          "Total Deductions": totalDeductions,
          "Gross Pay": MoneyService.normalize(pr.grossPay, currency),
          "Net Pay": MoneyService.normalize(pr.netPay, currency),
        };
      });
      filename = `payroll-detail-${startDate}-to-${endDate}`;
    } else if (domain === "payroll_summary") {
      const payroll = await ReportRepository.getPayrollSummaryExportRows(orgId, startDate, endDate);

      const summaryMap = new Map<
        string,
        {
          Period: string;
          Department: string;
          Currency: string;
          "Employee Count": number;
          "Total Gross": string;
          "Total Deductions": string;
          "Total Net": string;
        }
      >();

      for (const pr of payroll) {
        const snapshot = pr.calculationSnapshot as { salary?: { currency?: string } } | null;
        const currency = (snapshot?.salary?.currency || "USD").toUpperCase();
        const dept = pr.department || "Unassigned";
        const key = `${pr.periodId}::${dept}::${currency}`;

        if (!summaryMap.has(key)) {
          const zero = MoneyService.zero(currency);
          summaryMap.set(key, {
            Period: pr.periodName,
            Department: dept,
            Currency: currency,
            "Employee Count": 0,
            "Total Gross": zero,
            "Total Deductions": zero,
            "Total Net": zero,
          });
        }

        const row = summaryMap.get(key)!;
        const itemDeductions = MoneyService.add(
          pr.deductionAmount || "0",
          pr.unpaidAbsenceAmount || "0",
          currency
        );
        row["Employee Count"] += 1;
        row["Total Gross"] = MoneyService.add(row["Total Gross"], pr.grossPay || "0", currency);
        row["Total Deductions"] = MoneyService.add(
          row["Total Deductions"],
          itemDeductions,
          currency
        );
        row["Total Net"] = MoneyService.add(row["Total Net"], pr.netPay || "0", currency);
      }

      data = Array.from(summaryMap.values());
      filename = `payroll-summary-${startDate}-to-${endDate}`;
    } else if (domain === "payslip") {
      const payslipData = await ReportRepository.getPayslipExportRows(orgId, startDate, endDate, {
        employeeId,
      });
      data = payslipData.map((ps) => {
        const currency = (ps.currency || "USD").toUpperCase();
        return {
          "Payslip Number": ps.payslipNumber,
          Employee: ps.employeeName,
          "Employee Code": ps.employeeCode,
          Currency: currency,
          "Period Start": ps.periodStart,
          "Period End": ps.periodEnd,
          "Gross Pay": MoneyService.normalize(ps.grossPay, currency),
          Deductions: MoneyService.normalize(ps.totalDeductions, currency),
          "Net Pay": MoneyService.normalize(ps.netPay, currency),
          "Issued At (UTC)": ps.issuedAt ? new Date(ps.issuedAt).toISOString() : "",
        };
      });
      filename = `payslips-${startDate}-to-${endDate}`;
    } else {
      return createApiResponse({ success: false, message: "Invalid domain", status: 400 });
    }

    const format = (req.nextUrl.searchParams.get("format") || "csv").toLowerCase();
    const safeFilename = sanitizeFilename(filename) || "report-export";

    await AuditService.log({
      organizationId: orgId,
      userId: session.userId,
      action: "REPORT_EXPORTED",
      entity: "reports",
      details: { domain, format, startDate, endDate, rowCount: data.length },
    });

    if (format === "xlsx") {
      const xlsxBuffer = await generateXlsxBuffer(domain.toUpperCase(), data);
      return new NextResponse(new Uint8Array(xlsxBuffer), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${safeFilename}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }

    if (format === "pdf") {
      const pdfBuffer = await generatePdfReportBuffer({
        title: `Aura Report — ${domain.replace(/_/g, " ").toUpperCase()}`,
        subtitle: `Period: ${startDate} to ${endDate} | Rows: ${data.length} | Generated: ${new Date().toISOString()}`,
        rows: data,
      });
      return new NextResponse(new Uint8Array(pdfBuffer), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${safeFilename}.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const content = convertToCSV(data);
    return new NextResponse(content, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeFilename}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleApiError(error, "Failed to export report", "GET /api/reports/export");
  }
}
