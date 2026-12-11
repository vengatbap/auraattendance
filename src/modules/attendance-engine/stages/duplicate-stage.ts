import { PunchStage } from "../engine/pipeline";
import { PunchContext } from "../engine/context";
import { AttendanceEngineRepository } from "../repository/attendance-engine.repository";
import { AttendanceFlag } from "../types";

export class DuplicateStage implements PunchStage {
  async execute(context: PunchContext): Promise<void> {
    if (context.outcome === "REJECTED" || !context.employee || !context.resolvedPunchType) return;

    const orgId = context.trusted.organizationId;
    const employeeId = context.employee.id;
    const gapMinutes = context.organization?.minimumPunchGapMinutes ?? 5;
    if (gapMinutes <= 0) return;

    const nowTime =
      context.input.isOffline && context.input.capturedAt && !isNaN(Date.parse(context.input.capturedAt))
        ? new Date(context.input.capturedAt).getTime()
        : context.trusted.receivedAt.getTime();

    // Look back 24 hours regardless of UTC date boundary
    const lookbackStart = new Date(nowTime - 24 * 60 * 60 * 1000);
    const recentEvents = await AttendanceEngineRepository.findRecentEvents(
      orgId,
      employeeId,
      lookbackStart
    );

    for (const event of recentEvents) {
      // Block ANY rapid repeat punch (both IN->IN and accidental IN->OUT double-tap) within gapMinutes
      if (event.outcome === "ACCEPTED" || event.outcome === "ACCEPTED_WITH_WARNING") {
        const eventTime = new Date(event.capturedAt || event.receivedAt).getTime();
        const diffMs = Math.abs(nowTime - eventTime);
        const diffMins = diffMs / (1000 * 60);

        if (diffMins < gapMinutes) {
          context.flags.push(AttendanceFlag.DUPLICATE_PUNCH);
          context.outcome = "REJECTED";
          context.warnings.push(
            `Duplicate punch attempt blocked within minimum gap interval (${diffMins.toFixed(1)} mins elapsed, minimum gap is ${gapMinutes} mins)`
          );
          break;
        }
      }
    }
  }
}
