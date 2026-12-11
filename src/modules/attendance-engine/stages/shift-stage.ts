import { PunchStage } from "../engine/pipeline";
import { PunchContext } from "../engine/context";
import { AttendanceFlag } from "../types";

export class ShiftStage implements PunchStage {
  async execute(context: PunchContext): Promise<void> {
    if (context.outcome === "REJECTED" || !context.resolvedPunchType) return;

    const org = context.organization;
    const tz = org?.timezone || "UTC";

    const capturedTimeStr = context.input.capturedAt;
    if (capturedTimeStr) {
      const capturedDate = new Date(capturedTimeStr);
      if (!isNaN(capturedDate.getTime())) {
        const skewMs = Math.abs(context.trusted.receivedAt.getTime() - capturedDate.getTime());
        const allowedSkewMs = 5 * 60 * 1000;
        if (skewMs > allowedSkewMs) {
          context.flags.push(AttendanceFlag.CLOCK_DRIFT);
          context.warnings.push(
            `Clock drift detected: device time differs from server time by ${(skewMs / 1000 / 60).toFixed(1)} mins`
          );
        }
      }
    }

    if (context.resolvedPunchType === "CHECK_IN") {
      const lateAfterTime = org?.lateAfterTime;
      const gracePeriod = org?.gracePeriodMinutes ?? 0;

      if (!lateAfterTime) {
        context.resolvedStatus = "PRESENT";
        context.flags.push(AttendanceFlag.SHIFT_UNKNOWN);
        context.warnings.push("No lateAfterTime configuration defined; defaulting status to PRESENT");
        return;
      }

      // Use authoritative server receivedAt for online punches (prevents backdated clock spoofing);
      // use capturedAt only for legitimate offline punches
      const timeToCompare =
        context.input.isOffline && capturedTimeStr && !isNaN(Date.parse(capturedTimeStr))
          ? new Date(capturedTimeStr)
          : context.trusted.receivedAt;

      const localTime = this.getOrgLocalTime(timeToCompare, tz);
      const [thresholdHour, thresholdMinute] = lateAfterTime.split(":").map(Number);

      const thresholdMins = thresholdHour * 60 + thresholdMinute + gracePeriod;
      const localMins = localTime.hour * 60 + localTime.minute;

      context.resolvedStatus = localMins > thresholdMins ? "LATE" : "PRESENT";
    } else {
      context.resolvedStatus = "PRESENT";
    }
  }

  private getOrgLocalTime(date: Date, timezone: string): { hour: number; minute: number } {
    try {
      const formatter = new Intl.DateTimeFormat("en-US", {
        timeZone: timezone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23", // Guarantees 00-23 (prevents V8 midnight "24:xx" bug)
      });
      const parts = formatter.formatToParts(date);
      const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
      const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
      return { hour, minute };
    } catch {
      return { hour: date.getUTCHours(), minute: date.getUTCMinutes() };
    }
  }
}
