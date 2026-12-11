import { NextRequest, NextResponse } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, invalidUuidResponse, isValidUuid } from "@/lib/api-helpers";
import { PayslipRepository } from "@/modules/payroll/repository/payslip.repository";
import { organizationRepository } from "@/modules/platform/organizations/repository/organization.repository";
import { generatePayslipPdfBuffer } from "@/modules/reports/service/export-generator.service";
import { sanitizeFilename } from "@/lib/csv";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; employeeId: string }> }
) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "payroll.payslip.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const { id: runId, employeeId } = await params;
    if (!isValidUuid(runId)) return invalidUuidResponse("runId");
    if (!isValidUuid(employeeId)) return invalidUuidResponse("employeeId");

    const [payslip, org] = await Promise.all([
      PayslipRepository.findLatestForEmployee(tenantId, employeeId, runId),
      organizationRepository.findById(tenantId),
    ]);

    if (!payslip) {
      return createApiResponse({ success: false, message: "Payslip not found", status: 404 });
    }

    const snapshot = payslip.item.calculationSnapshot as {
      employee?: { name?: string; employeeCode?: string; department?: string | null; designation?: string | null };
      calculations?: Record<string, string>;
    };

    const pdfBuffer = await generatePayslipPdfBuffer({
      companyName: org?.companyName || org?.name || "Organization",
      payslipNumber: payslip.payslipNumber,
      periodStart: payslip.periodStart,
      periodEnd: payslip.periodEnd,
      issuedAt: payslip.issuedAt ? new Date(payslip.issuedAt).toISOString().split("T")[0] : "N/A",
      employeeName: snapshot?.employee?.name ?? payslip.employee?.name ?? "Unknown",
      employeeCode: snapshot?.employee?.employeeCode ?? payslip.employee?.employeeCode ?? "—",
      department: snapshot?.employee?.department ?? payslip.employee?.department ?? "N/A",
      designation: snapshot?.employee?.designation ?? payslip.employee?.designation ?? "N/A",
      currency: payslip.currency,
      basicSalary: snapshot?.calculations?.basicSalary ?? payslip.item.basicSalary,
      allowanceAmount: snapshot?.calculations?.allowanceAmount ?? payslip.item.allowanceAmount,
      overtimeAmount: snapshot?.calculations?.overtimeAmount ?? payslip.item.overtimeAmount,
      grossPay: payslip.grossPay,
      deductionAmount: snapshot?.calculations?.deductionAmount ?? payslip.item.deductionAmount,
      unpaidAbsenceAmount: snapshot?.calculations?.unpaidAbsenceAmount ?? payslip.item.unpaidAbsenceAmount,
      totalDeductions: payslip.totalDeductions,
      netPay: payslip.netPay,
      presentDays: snapshot?.calculations?.presentDays ?? payslip.item.presentDays,
      paidLeaveDays: snapshot?.calculations?.paidLeaveDays ?? payslip.item.paidLeaveDays,
      unpaidLeaveDays: snapshot?.calculations?.unpaidLeaveDays ?? payslip.item.unpaidLeaveDays,
      absentDays: snapshot?.calculations?.absentDays ?? payslip.item.absentDays,
    });

    const filename = `${sanitizeFilename(payslip.payslipNumber)}.pdf`;
    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    return handleApiError(error, "Failed to generate PDF payslip", "GET /api/payroll/runs/[id]/payslips/[employeeId]/pdf");
  }
}
