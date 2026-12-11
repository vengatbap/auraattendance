import { PunchStage } from "../engine/pipeline";
import { PunchContext } from "../engine/context";
import { AttendanceEngineRepository } from "../repository/attendance-engine.repository";
import { formatOrgDateString } from "./attendance-state-stage";
import { PunchResult } from "../types";

export class PersistStage implements PunchStage {
  async execute(context: PunchContext): Promise<void> {
    if (context.outcome === undefined) {
      context.outcome = "REJECTED";
    }

    const orgId = context.trusted.organizationId;
    const tz = context.organization?.timezone || "UTC";
    const clientEventId = context.input.clientEventId;

    const occurredDate =
      context.input.isOffline && context.input.capturedAt && !isNaN(Date.parse(context.input.capturedAt))
        ? new Date(context.input.capturedAt)
        : context.trusted.receivedAt;

    const dateString = formatOrgDateString(occurredDate, tz);

    // True [0..1] similarity score (higher = better match) derived from Euclidean distance
    const similarityScore =
      context.faceDistance !== undefined
        ? Math.max(0, Math.min(1, Number((1 - context.faceDistance).toFixed(4))))
        : null;

    const eventInsert = {
      organizationId: orgId,
      employeeId: context.employee?.id ?? null,
      siteId: context.site?.id ?? null,
      clientEventId,
      eventType: context.result?.action || "CHECK_IN",
      outcome: context.outcome,
      capturedAt: occurredDate,
      receivedAt: context.trusted.receivedAt,
      gpsLatitude: context.input.latitude ?? null,
      gpsLongitude: context.input.longitude ?? null,
      gpsDistanceMeters: context.gpsDistanceMeters ?? null,
      faceDistance: context.faceDistance ?? null,
      faceThreshold: context.faceThreshold ?? null,
      faceMatchPassed: context.faceMatchPassed ?? null,
      deviceInfo: context.input.deviceInfo ?? null,
      browser: context.input.browser ?? null,
      ipAddress: context.trusted.ipAddress ?? null,
      isOffline: context.input.isOffline ?? false,
      flags: context.flags,
      warnings: context.warnings,
      resultSnapshot: context.result ?? null,
      requestId: context.requestId,
      authenticationMethod: context.authMethod || "FACE",
      authenticationResult: context.authResult || "FAILED",
      performedBy: context.trusted.performedBy ?? null,
    };

    try {
      if (context.outcome === "REJECTED" || !context.employee) {
        const savedEvent = await AttendanceEngineRepository.persistEventOnly(eventInsert);
        context.attendanceEvent = savedEvent;
      } else {
        const resolvedAction = context.result?.action;

        const result = await AttendanceEngineRepository.persistPunchTransaction(
          eventInsert,
          async (tx) => {
            if (resolvedAction === "CHECK_IN") {
              const statusVal = (context.resolvedStatus || "PRESENT").toLowerCase() as
                | "present"
                | "late"
                | "absent";

              return await AttendanceEngineRepository.insertAttendanceLog(tx, {
                organizationId: orgId,
                employeeId: context.employee!.id,
                siteId: context.site?.id ?? null,
                date: dateString,
                checkInTime: occurredDate,
                status: statusVal,
                deviceInfo: context.input.deviceInfo ?? null,
                browser: context.input.browser ?? null,
                photoUrl: context.input.photoUrl ?? null,
                confidenceScore: similarityScore,
                gpsDistanceMeters: context.gpsDistanceMeters ?? null,
                gpsLatitude: context.input.latitude ?? null,
                gpsLongitude: context.input.longitude ?? null,
                ipAddress: context.trusted.ipAddress ?? null,
                punchType: "in",
                flags: context.flags,
                requestId: context.requestId,
                isOffline: context.input.isOffline ?? false,
                authenticationMethod: context.authMethod || "FACE",
                authenticationResult: context.authResult || "VERIFIED",
                performedBy: context.trusted.performedBy ?? null,
              });
            }

            const logId = context.currentLog?.id;
            if (!logId) return null;

            const previousFlags = (context.currentLog?.flags || []) as string[];
            const mergedFlags = Array.from(new Set([...previousFlags, ...context.flags]));

            return await AttendanceEngineRepository.updateAttendanceLogCheckout(
              tx,
              logId,
              orgId,
              context.currentLog!.version ?? 1,
              {
                checkOutTime: occurredDate,
                flags: mergedFlags,
                requestId: context.requestId,
                isOffline: context.currentLog!.isOffline || (context.input.isOffline ?? false),
              }
            );
          }
        );

        context.attendanceEvent = result.event;
        if (result.log) {
          context.attendanceLog = result.log;
        }
      }
    } catch (err: unknown) {
      const errObj = err as { code?: string; cause?: { code?: string } };
      const pgCode = errObj?.code || errObj?.cause?.code;
      const isUniqueViolation =
        pgCode === "23505" ||
        String(err).includes("unique constraint") ||
        String(err).includes("duplicate key");

      if (isUniqueViolation && clientEventId) {
        const existingEvent = await AttendanceEngineRepository.findEventByIdempotency(
          orgId,
          clientEventId
        );
        if (existingEvent) {
          context.isIdempotentRepeat = true;
          context.originalResult = existingEvent.resultSnapshot as PunchResult;
          return;
        }
      }
      throw err;
    }
  }
}
