import { db } from "@/db";
import { attendanceLogs, attendanceAdjustments, employees, organizations } from "@/db/schema";
import { and, eq, desc, inArray, isNull } from "drizzle-orm";
import { AuditService } from "@/modules/audit/service/audit.service";
import { formatOrgDateString } from "@/modules/attendance-engine/stages/attendance-state-stage";
import { AppError } from "@/lib/errors";

export enum AnomalyType {
  MISSING_CHECKOUT = "MISSING_CHECKOUT",
  OUTSIDE_GEOFENCE = "OUTSIDE_GEOFENCE",
  FACE_LOW_CONFIDENCE = "FACE_LOW_CONFIDENCE",
  DUPLICATE_PUNCH = "DUPLICATE_PUNCH",
  OFFLINE_SYNC = "OFFLINE_SYNC",
  FACE_NOT_REGISTERED = "FACE_NOT_REGISTERED",
}

export interface AnomalyEmployeeSummary {
  id: string;
  name: string;
  employeeCode: string;
  [key: string]: unknown;
}

export interface AnomalyItem {
  id: string;
  logId: string | null;
  employeeId?: string;
  employee: AnomalyEmployeeSummary;
  type: AnomalyType;
  title: string;
  description: string;
  data: Record<string, unknown>;
}

export class OperationsService {
  static async getAnomalies(organizationId: string): Promise<AnomalyItem[]> {
    const anomalies: AnomalyItem[] = [];

    const [org] = await db
      .select({ timezone: organizations.timezone })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    const tz = org?.timezone || "UTC";
    const todayStr = formatOrgDateString(new Date(), tz);

    const logs = await db.query.attendanceLogs.findMany({
      where: and(
        eq(attendanceLogs.organizationId, organizationId),
        isNull(attendanceLogs.deletedAt)
      ),
      with: { employee: true, site: true },
      orderBy: [desc(attendanceLogs.createdAt)],
      limit: 200,
    });

    const logIds = logs.map((l) => l.id);
    const resolvedLogIds = new Set<string>();

    if (logIds.length > 0) {
      const adjustments = await db.query.attendanceAdjustments.findMany({
        where: and(
          eq(attendanceAdjustments.organizationId, organizationId),
          inArray(attendanceAdjustments.attendanceLogId, logIds)
        ),
      });
      adjustments.forEach((adj) => resolvedLogIds.add(adj.attendanceLogId));
    }

    for (const log of logs) {
      if (resolvedLogIds.has(log.id)) continue;

      const dateStr = String(log.date).slice(0, 10);
      const flags = (log.flags as string[]) || [];
      const siteRadius = log.site?.radius ?? 50;

      // MISSING_CHECKOUT
      if (log.checkInTime && !log.checkOutTime && dateStr < todayStr) {
        anomalies.push({
          id: `MC_${log.id}`,
          logId: log.id,
          employee: log.employee,
          type: AnomalyType.MISSING_CHECKOUT,
          title: "Missing Checkout",
          description: `Employee missed checkout on ${dateStr}.`,
          data: log,
        });
        continue;
      }

      // OUTSIDE_GEOFENCE (uses actual site radius instead of hardcoded 50m)
      if (
        (log.gpsDistanceMeters !== null && log.gpsDistanceMeters > siteRadius) ||
        flags.includes("OUTSIDE_GEOFENCE")
      ) {
        anomalies.push({
          id: `OG_${log.id}`,
          logId: log.id,
          employee: log.employee,
          type: AnomalyType.OUTSIDE_GEOFENCE,
          title: "Outside Geofence",
          description: `Punch recorded outside allowed ${siteRadius}m radius.`,
          data: log,
        });
        continue;
      }

      // FACE_LOW_CONFIDENCE (confidenceScore is now true [0..1] similarity; < 0.45 is low)
      if (
        log.authenticationMethod === "FACE" &&
        log.confidenceScore !== null &&
        log.confidenceScore < 0.45
      ) {
        anomalies.push({
          id: `FLC_${log.id}`,
          logId: log.id,
          employee: log.employee,
          type: AnomalyType.FACE_LOW_CONFIDENCE,
          title: "Face Low Confidence",
          description: `Similarity score: ${Math.round(log.confidenceScore * 100)}%`,
          data: log,
        });
        continue;
      }

      // OFFLINE_SYNC
      if (log.isOffline) {
        anomalies.push({
          id: `OS_${log.id}`,
          logId: log.id,
          employee: log.employee,
          type: AnomalyType.OFFLINE_SYNC,
          title: "Offline Sync",
          description: "Punch was synchronized while offline.",
          data: log,
        });
        continue;
      }

      // DUPLICATE_PUNCH
      if (flags.includes("DUPLICATE_PUNCH")) {
        anomalies.push({
          id: `DP_${log.id}`,
          logId: log.id,
          employee: log.employee,
          type: AnomalyType.DUPLICATE_PUNCH,
          title: "Duplicate Punch",
          description: "Multiple punches within minimum gap.",
          data: log,
        });
      }
    }

    // FACE_NOT_REGISTERED (only active, non-deleted employees without an active face profile)
    const activeEmployees = await db.query.employees.findMany({
      where: and(
        eq(employees.organizationId, organizationId),
        eq(employees.status, "active"),
        eq(employees.isActive, true),
        isNull(employees.deletedAt)
      ),
      with: { faceProfiles: true },
    });

    for (const emp of activeEmployees) {
      const hasActiveFace = emp.faceProfiles.some((fp) => fp.isActive && fp.deletedAt === null);
      if (!hasActiveFace) {
        anomalies.push({
          id: `FNR_${emp.id}`,
          logId: null,
          employeeId: emp.id,
          employee: emp,
          type: AnomalyType.FACE_NOT_REGISTERED,
          title: "Face Not Registered",
          description: "Active employee does not have an enrolled face profile.",
          data: emp,
        });
      }
    }

    return anomalies;
  }

  static async resolve(
    organizationId: string,
    userId: string,
    id: string,
    resolutionType: string,
    reason: string,
    extraData?: Record<string, unknown>
  ) {
    const logId = id.split("_").slice(1).join("_");

    if (id.startsWith("FNR_")) {
      await AuditService.log({
        organizationId,
        userId,
        action: `resolve_face_not_registered_${resolutionType}`,
        entity: "employees",
        entityId: logId,
        details: { reason },
      });
      return { success: true };
    }

    await db.transaction(async (tx) => {
      const [log] = await tx
        .select()
        .from(attendanceLogs)
        .where(
          and(
            eq(attendanceLogs.id, logId),
            eq(attendanceLogs.organizationId, organizationId),
            isNull(attendanceLogs.deletedAt)
          )
        );

      if (!log) {
        throw new AppError("Attendance log not found", 404, "LOG_NOT_FOUND");
      }

      const currentVersion = log.version ?? 1;
      const updateData: Partial<typeof attendanceLogs.$inferInsert> = {
        updatedAt: new Date(),
        performedBy: userId,
      };
      const afterState: Record<string, unknown> = { ...log };

      if (id.startsWith("MC_") && resolutionType === "suggest_checkout") {
        if (!extraData?.checkOutTime || typeof extraData.checkOutTime !== "string") {
          throw new AppError(
            "A valid checkOutTime is required for suggest_checkout resolution",
            400,
            "INVALID_CHECKOUT_TIME"
          );
        }
        const parsedCheckOut = new Date(extraData.checkOutTime);
        if (Number.isNaN(parsedCheckOut.getTime())) {
          throw new AppError("Invalid checkOutTime date format", 400, "INVALID_CHECKOUT_TIME");
        }
        if (log.checkInTime && parsedCheckOut < new Date(log.checkInTime)) {
          throw new AppError(
            "Checkout time cannot be earlier than check-in time",
            400,
            "INVALID_CHECKOUT_TIME"
          );
        }
        updateData.checkOutTime = parsedCheckOut;
        updateData.punchType = "out";
        afterState.checkOutTime = parsedCheckOut;
      } else if (id.startsWith("OG_") && resolutionType === "adjust") {
        if (typeof extraData?.status === "string") {
          updateData.status = extraData.status;
          afterState.status = extraData.status;
        }
      } else if (resolutionType === "reject") {
        // Real rejection effect: mark attendance log absent & failed authentication
        updateData.status = "absent";
        updateData.authenticationResult = "FAILED";
        afterState.status = "absent";
        afterState.authenticationResult = "FAILED";
      } else if (resolutionType === "mark_leave") {
        updateData.status = "absent";
        const currentFlags = (log.flags as string[]) || [];
        updateData.flags = Array.from(new Set([...currentFlags, "MARKED_ON_LEAVE"]));
        afterState.status = "absent";
      } else if (
        resolutionType === "accept" ||
        resolutionType === "keep_original" ||
        resolutionType === "review" ||
        resolutionType === "dismiss"
      ) {
        updateData.authenticationResult = "VERIFIED";
        afterState.authenticationResult = "VERIFIED";
      }

      // Preserve original authenticationMethod on attendance_logs; attribute supervisor via performedBy
      const [updated] = await tx
        .update(attendanceLogs)
        .set({ ...updateData, version: currentVersion + 1 })
        .where(
          and(
            eq(attendanceLogs.id, logId),
            eq(attendanceLogs.organizationId, organizationId),
            eq(attendanceLogs.version, currentVersion)
          )
        )
        .returning();

      if (!updated) {
        throw new AppError(
          "Attendance log was modified concurrently. Please refresh and retry.",
          409,
          "CONCURRENCY_CONFLICT"
        );
      }

      await tx.insert(attendanceAdjustments).values({
        organizationId,
        attendanceLogId: logId,
        adjustedByUserId: userId,
        type: `RESOLUTION_${resolutionType.toUpperCase()}`,
        reason,
        before: log,
        after: afterState,
      });
    });

    await AuditService.log({
      organizationId,
      userId,
      action: `resolve_anomaly_${resolutionType}`,
      entity: "attendance_logs",
      entityId: logId,
      details: { reason, logId, resolutionType },
    });

    return { success: true };
  }
}
