import { PunchStage } from "../engine/pipeline";
import { PunchContext } from "../engine/context";
import { AttendanceFlag, AttendanceOutcome } from "../types";

export class DecisionStage implements PunchStage {
  async execute(context: PunchContext): Promise<void> {
    if (context.outcome !== "REJECTED") {
      let finalOutcome: AttendanceOutcome = "ACCEPTED";

      if (
        context.flags.includes(AttendanceFlag.FACE_NOT_REGISTERED) ||
        context.flags.includes(AttendanceFlag.DUPLICATE_PUNCH) ||
        context.flags.includes(AttendanceFlag.LIVENESS_FAILED) ||
        context.flags.includes(AttendanceFlag.MULTIPLE_PUNCH_BLOCKED) ||
        context.flags.includes(AttendanceFlag.OFFLINE_PIN_PROHIBITED) ||
        context.authResult !== "VERIFIED"
      ) {
        finalOutcome = "REJECTED";
      } else if (
        context.flags.includes(AttendanceFlag.OUTSIDE_GEOFENCE) ||
        context.flags.includes(AttendanceFlag.GPS_UNAVAILABLE) ||
        context.flags.includes(AttendanceFlag.CLOCK_DRIFT)
      ) {
        finalOutcome = "ACCEPTED_WITH_WARNING";
      }

      context.outcome = finalOutcome;
    }

    const finalType = context.resolvedPunchType || (context.currentLog ? "CHECK_OUT" : "CHECK_IN");
    const faceScore =
      context.faceDistance !== undefined
        ? Math.max(0, Math.min(1, Number((1 - context.faceDistance).toFixed(4))))
        : undefined;

    context.result = {
      success: context.outcome !== "REJECTED",
      action: finalType === "CHECK_IN" ? "CHECK_IN" : "CHECK_OUT",
      status: context.resolvedStatus || "UNKNOWN",
      employee: context.employee
        ? {
            id: context.employee.id,
            employeeCode: context.employee.employeeCode,
            name: context.employee.name,
          }
        : null,
      site: context.site ? { id: context.site.id, name: context.site.name } : null,
      faceScore,
      gpsDistanceMeters: context.gpsDistanceMeters,
      flags: context.flags,
      warnings: context.warnings,
      occurredAt:
        context.input.isOffline && context.input.capturedAt
          ? context.input.capturedAt
          : context.trusted.receivedAt.toISOString(),
      requestId: context.requestId,
      errorCode:
        context.outcome === "REJECTED"
          ? context.flags[0] || "PUNCH_REJECTED"
          : undefined,
      errorMessage:
        context.outcome === "REJECTED"
          ? context.warnings[0] || "Punch rejected by attendance policy"
          : undefined,
    };
  }
}
