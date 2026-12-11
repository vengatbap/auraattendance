import { NextRequest } from "next/server";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { FeatureService, FeatureRegistry } from "@/lib/features";
import { handleApiError, invalidUuidResponse, isValidUuid } from "@/lib/api-helpers";
import { ReportRepository } from "@/modules/reports/repository/report.repository";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }

    if (PermissionService.cannot(session, "report.read")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const isFeatureEnabled = await FeatureService.isEnabled(tenantId, FeatureRegistry.REPORTS);
    if (!isFeatureEnabled) {
      return createApiResponse({
        success: false,
        message: "Forbidden: reports feature is disabled for this organization",
        status: 403,
      });
    }

    const type = req.nextUrl.searchParams.get("type") || "daily";
    const date = req.nextUrl.searchParams.get("date");
    const month = req.nextUrl.searchParams.get("month");
    const siteId = req.nextUrl.searchParams.get("siteId");

    if (siteId && !isValidUuid(siteId)) {
      return invalidUuidResponse("siteId");
    }

    if (type === "daily" && date) {
      if (!ISO_DATE_RE.test(date)) {
        return createApiResponse({ success: false, message: "Invalid date format (YYYY-MM-DD)", status: 400 });
      }
      const logs = await ReportRepository.getDailyAttendanceReport(tenantId, date, siteId);

      return createApiResponse({
        success: true,
        message: "Daily report generated",
        data: {
          type: "daily",
          date,
          data: logs.map((log) => ({
            ...log,
            hours:
              log.checkInTime && log.checkOutTime
                ? Math.max(
                    0,
                    (new Date(log.checkOutTime).getTime() - new Date(log.checkInTime).getTime()) /
                      (1000 * 60 * 60)
                  ).toFixed(2)
                : "0.00",
          })),
        },
      });
    }

    if (type === "monthly" && month) {
      if (!MONTH_RE.test(month)) {
        return createApiResponse({ success: false, message: "Invalid month format (YYYY-MM)", status: 400 });
      }
      const [yearStr, monthStr] = month.split("-");
      const yearNum = Number(yearStr);
      const monthNum = Number(monthStr);
      const startDate = `${yearStr}-${monthStr}-01`;
      // Use UTC date math to avoid dropping the last day of the month in UTC+ timezones
      const lastDay = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
      const endDate = `${yearStr}-${monthStr}-${String(lastDay).padStart(2, "0")}`;

      const logs = await ReportRepository.getMonthlyAttendanceReport(
        tenantId,
        startDate,
        endDate,
        siteId
      );

      const summary: Record<
        string,
        {
          employeeName: string;
          employeeId: string;
          present: number;
          absent: number;
          late: number;
          workingHours: number;
        }
      > = {};

      logs.forEach((log) => {
        if (!summary[log.employeeUuid]) {
          summary[log.employeeUuid] = {
            employeeName: log.employeeName,
            employeeId: log.employeeId,
            present: 0,
            absent: 0,
            late: 0,
            workingHours: 0,
          };
        }
        if (log.status === "present") summary[log.employeeUuid].present++;
        else if (log.status === "absent") summary[log.employeeUuid].absent++;
        else if (log.status === "late") summary[log.employeeUuid].late++;

        if (log.checkInTime && log.checkOutTime) {
          const hours = Math.max(
            0,
            (new Date(log.checkOutTime).getTime() - new Date(log.checkInTime).getTime()) /
              (1000 * 60 * 60)
          );
          summary[log.employeeUuid].workingHours += hours;
        }
      });

      return createApiResponse({
        success: true,
        message: "Monthly report generated",
        data: {
          type: "monthly",
          month,
          data: Object.values(summary).map((emp) => ({
            ...emp,
            workingHours: emp.workingHours.toFixed(2),
          })),
        },
      });
    }

    if (type === "site" && date) {
      if (!ISO_DATE_RE.test(date)) {
        return createApiResponse({ success: false, message: "Invalid date format (YYYY-MM-DD)", status: 400 });
      }
      const logs = await ReportRepository.getSiteAttendanceReport(tenantId, date);

      const summary: Record<
        string,
        {
          siteName: string;
          siteId: string | null;
          todaysAttendance: number;
          employees: string[];
          totalHours: number;
        }
      > = {};

      logs.forEach((log) => {
        // Do not count explicit absent records as present attendance
        if (log.status === "absent") return;

        const key = log.siteId || "unknown";
        if (!summary[key]) {
          summary[key] = {
            siteName: log.siteName || "Unknown Site",
            siteId: log.siteId,
            todaysAttendance: 0,
            employees: [],
            totalHours: 0,
          };
        }
        summary[key].todaysAttendance++;
        summary[key].employees.push(log.employeeName);

        if (log.checkInTime && log.checkOutTime) {
          const hours = Math.max(
            0,
            (new Date(log.checkOutTime).getTime() - new Date(log.checkInTime).getTime()) /
              (1000 * 60 * 60)
          );
          summary[key].totalHours += hours;
        }
      });

      return createApiResponse({
        success: true,
        message: "Site report generated",
        data: {
          type: "site",
          date,
          data: Object.values(summary).map((site) => ({
            ...site,
            totalHours: site.totalHours.toFixed(2),
          })),
        },
      });
    }

    return createApiResponse({
      success: false,
      message: "Invalid report parameters",
      status: 400,
    });
  } catch (error) {
    return handleApiError(error, "Failed to generate report", "GET /api/reports/generate");
  }
}
