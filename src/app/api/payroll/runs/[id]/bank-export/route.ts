import { NextRequest, NextResponse } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, invalidUuidResponse, isValidUuid } from "@/lib/api-helpers";
import { PayrollRunRepository } from "@/modules/payroll/repository/payroll-run.repository";
import { PayrollItemRepository } from "@/modules/payroll/repository/payroll-item.repository";
import { organizationRepository } from "@/modules/platform/organizations/repository/organization.repository";
import { ComplianceService } from "@/modules/compliance/compliance.service";
import { AuditService } from "@/modules/audit/service/audit.service";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "payroll.export")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const { id: runId } = await params;
    if (!isValidUuid(runId)) return invalidUuidResponse("runId");

    const [run, items, org] = await Promise.all([
      PayrollRunRepository.findByIdWithPeriod(runId, tenantId),
      PayrollItemRepository.findByRunId(tenantId, runId),
      organizationRepository.findById(tenantId),
    ]);

    if (!run || !run.period) {
      return createApiResponse({ success: false, message: "Payroll run not found", status: 404 });
    }

    const format = (req.nextUrl.searchParams.get("format") || (org?.countryCode === "IN" ? "neft" : "wps")).toLowerCase();

    const rows = items.map((item) => {
      const snap = item.calculationSnapshot as { salary?: { currency?: string } };
      return {
        employeeCode: item.employee.employeeCode,
        employeeName: item.employee.name,
        governmentId: item.employee.governmentId,
        iban: item.employee.iban,
        bankAccountNumber: item.employee.bankAccountNumber,
        bankIfsc: item.employee.bankIfsc,
        bankName: item.employee.bankName,
        netPay: item.netPay,
        basicSalary: item.basicSalary,
        allowanceAmount: item.allowanceAmount,
        deductionAmount: item.deductionAmount,
        presentDays: item.presentDays,
        currency: snap?.salary?.currency || org?.defaultCurrency || "BHD",
      };
    });

    const exported =
      format === "neft"
        ? ComplianceService.generateIndiaNeftCsv({
            companyName: org?.companyName || org?.name || "AuraOrg",
            periodName: run.period.name,
            rows,
          })
        : ComplianceService.generateWpsSif({
            employerId: org?.slug || tenantId.slice(0, 10),
            bankRoutingCode: req.nextUrl.searchParams.get("routingCode") || "000000000",
            periodStart: run.period.periodStart,
            periodEnd: run.period.periodEnd,
            payMonth: `${run.period.periodStart.slice(5, 7)}${run.period.periodStart.slice(0, 4)}`,
            rows,
          });

    await AuditService.log({
      organizationId: tenantId,
      userId: session.userId,
      action: "PAYROLL_BANK_FILE_EXPORTED",
      entity: "payroll_runs",
      entityId: runId,
      details: { format, rowCount: rows.length, filename: exported.filename },
    });

    return new NextResponse(exported.content, {
      status: 200,
      headers: {
        "Content-Type": exported.mimeType,
        "Content-Disposition": `attachment; filename="${exported.filename}"`,
      },
    });
  } catch (error) {
    return handleApiError(error, "Failed to generate bank transfer file", "GET /api/payroll/runs/[id]/bank-export");
  }
}
