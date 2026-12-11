import { AttendanceEngineRepository } from "../repository/attendance-engine.repository";

export interface AttendancePayrollSummary {
  employeeId: string;
  periodStart: Date;
  periodEnd: Date;
  scheduledDays: number;
  presentDays: number;
  absentDays: number;
  overtimeHours: number;
  missingCheckoutDays: number;
  attendanceWarningDays: number;
}

export class AttendanceSummaryService {
  static async getBatchAttendancePayrollSummaries(
    organizationId: string,
    employeeIds: string[],
    periodStart: string,
    periodEnd: string
  ): Promise<Record<string, AttendancePayrollSummary>> {
    const relevantLogs = await AttendanceEngineRepository.findLogsInRangeForEmployees(
      organizationId,
      employeeIds,
      periodStart,
      periodEnd
    );

    const summaries: Record<string, AttendancePayrollSummary> = {};
    for (const empId of employeeIds) {
      summaries[empId] = {
        employeeId: empId,
        periodStart: new Date(`${periodStart}T00:00:00Z`),
        periodEnd: new Date(`${periodEnd}T00:00:00Z`),
        scheduledDays: 0,
        presentDays: 0,
        absentDays: 0,
        overtimeHours: 0,
        missingCheckoutDays: 0,
        attendanceWarningDays: 0,
      };
    }

    const workedMsMap: Record<string, number> = {};

    for (const log of relevantLogs) {
      const empId = log.employeeId;
      const summary = summaries[empId];
      if (!summary) continue;

      if (log.status === "present" || log.status === "late") {
        summary.presentDays++;
      } else if (log.status === "absent") {
        summary.absentDays++;
      }

      if (log.status === "late") {
        summary.attendanceWarningDays++;
      }

      if (log.checkInTime && !log.checkOutTime) {
        summary.missingCheckoutDays++;
      }

      if (log.checkInTime && log.checkOutTime) {
        const checkIn = new Date(log.checkInTime).getTime();
        const checkOut = new Date(log.checkOutTime).getTime();
        if (checkOut > checkIn) {
          workedMsMap[empId] = (workedMsMap[empId] || 0) + (checkOut - checkIn);
        }
      }
    }

    for (const empId of employeeIds) {
      const summary = summaries[empId];
      const totalWorkedMs = workedMsMap[empId] || 0;
      const totalWorkedHours = totalWorkedMs / (1000 * 60 * 60);
      const expectedHours = summary.presentDays * 8;
      const overtimeHours = totalWorkedHours > expectedHours ? totalWorkedHours - expectedHours : 0;

      summary.overtimeHours = parseFloat(overtimeHours.toFixed(2));
      summary.scheduledDays = summary.presentDays + summary.absentDays;
    }

    return summaries;
  }

  static async getAttendancePayrollSummary(
    organizationId: string,
    employeeId: string,
    periodStart: string,
    periodEnd: string
  ): Promise<AttendancePayrollSummary> {
    const batch = await this.getBatchAttendancePayrollSummaries(
      organizationId,
      [employeeId],
      periodStart,
      periodEnd
    );
    return batch[employeeId];
  }
}
