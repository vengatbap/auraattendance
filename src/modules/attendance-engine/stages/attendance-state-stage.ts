import { PunchStage } from "../engine/pipeline";
import { PunchContext } from "../engine/context";
import { AttendanceEngineRepository } from "../repository/attendance-engine.repository";
import { AttendanceFlag } from "../types";

export function formatOrgDateString(date: Date, timezone: string): string {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const parts = formatter.formatToParts(date);
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    return `${year}-${month}-${day}`;
  } catch {
    const yyyy = date.getUTCFullYear();
    const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(date.getUTCDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }
}

export class AttendanceStateStage implements PunchStage {
  async execute(context: PunchContext): Promise<void> {
    if (context.outcome === "REJECTED" || !context.employee) return;

    const orgId = context.trusted.organizationId;
    const employeeId = context.employee.id;
    const tz = context.organization?.timezone || "UTC";

    // Use capturedAt for offline synced punches so previous-day punches book to their true date
    const referenceDate =
      context.input.isOffline && context.input.capturedAt && !isNaN(Date.parse(context.input.capturedAt))
        ? new Date(context.input.capturedAt)
        : context.trusted.receivedAt;

    const dateString = formatOrgDateString(referenceDate, tz);

    const openLog = await AttendanceEngineRepository.findOpenAttendanceLog(
      orgId,
      employeeId,
      dateString
    );

    if (openLog && openLog.checkInTime && !openLog.checkOutTime) {
      context.resolvedPunchType = "CHECK_OUT";
      context.currentLog = openLog;
    } else {
      // Enforce allowMultiplePunches organization policy
      if (context.organization?.allowMultiplePunches === false) {
        const existingCount = await AttendanceEngineRepository.countDayAttendanceLogs(
          orgId,
          employeeId,
          dateString
        );
        if (existingCount > 0) {
          context.outcome = "REJECTED";
          context.flags.push(AttendanceFlag.MULTIPLE_PUNCH_BLOCKED);
          context.warnings.push(
            "Multiple check-ins per day are disabled by organization attendance policy."
          );
          return;
        }
      }
      context.resolvedPunchType = "CHECK_IN";
    }
  }
}
