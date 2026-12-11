import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/api-helpers";
import { EmployeeLifecycleRepository } from "@/modules/employees/repository/employee-lifecycle.repository";
import { LeaveBalanceService } from "@/modules/leave/service/leave-balance.service";
import { LeaveService } from "@/modules/leave/service/leave.service";
import { PayslipRepository } from "@/modules/payroll/repository/payslip.repository";
import { attendanceRepository } from "@/modules/attendance/repository/attendance.repository";

export async function GET() {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "ess.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const employee = await EmployeeLifecycleRepository.findEmployeeByUserId(tenantId, session.userId);
    if (!employee) {
      return createApiResponse({
        success: true,
        message: "No linked employee record found for this user account",
        data: { linked: false, employee: null },
      });
    }

    const year = new Date().getFullYear();
    const [leaveBalances, leaveRequests, allPayslips, documents, lifecycleEvents, recentAttendance] =
      await Promise.all([
        LeaveBalanceService.getEmployeeBalances(tenantId, employee.id, year),
        LeaveService.listRequests(tenantId, { employeeId: employee.id }),
        PayslipRepository.listByOrganization(tenantId),
        EmployeeLifecycleRepository.listDocuments(tenantId, employee.id),
        EmployeeLifecycleRepository.listLifecycleEvents(tenantId, employee.id),
        attendanceRepository.listLogs({
          organizationId: tenantId,
          search: employee.employeeCode,
          limit: 15,
          offset: 0,
        }),
      ]);

    const myPayslips = allPayslips.filter((p) => p.employeeId === employee.id);

    return createApiResponse({
      success: true,
      message: "Employee self-service profile loaded",
      data: {
        linked: true,
        employee,
        leaveBalances,
        leaveRequests,
        payslips: myPayslips,
        documents,
        lifecycleEvents,
        recentAttendance,
      },
    });
  } catch (error) {
    return handleApiError(error, "Failed to load self-service data", "GET /api/ess/me");
  }
}
