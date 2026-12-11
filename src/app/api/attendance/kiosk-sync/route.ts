import { NextRequest } from "next/server";
import { logger } from "@/lib/logger";
import { getSession, getTenantId, signKioskToken } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { isAllowed } from "@/lib/rate-limit";
import { hashToken } from "@/lib/crypto";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/api-helpers";
import { kioskRepository } from "@/modules/attendance-engine/repository/kiosk.repository";

export async function GET(req: NextRequest) {
  return logger.track("GET /api/attendance/kiosk-sync", async () => {
    try {
      const ipAddress =
        req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        req.headers.get("x-real-ip") ??
        "127.0.0.1";

      if (!isAllowed(`kiosk_sync:${ipAddress}`, 20, 60 * 1000)) {
        return createApiResponse({
          success: false,
          message: "Too many kiosk sync requests. Please try again later.",
          status: 429,
        });
      }

      let orgId: string | null = null;
      let kioskId = "kiosk_session";
      let allowedSiteId: string | undefined = undefined;

      // 1. Prefer per-tenant revocable kiosk device key (x-kiosk-key)
      const providedDeviceKey = req.headers.get("x-kiosk-key");
      if (providedDeviceKey) {
        const device = await kioskRepository.findActiveDeviceByTokenHash(
          hashToken(providedDeviceKey)
        );
        if (!device) {
          return createApiResponse({
            success: false,
            message: "Unauthorized: invalid or revoked kiosk device key",
            status: 401,
          });
        }
        orgId = device.organizationId;
        kioskId = device.id;
        allowedSiteId = device.siteId ?? undefined;
        await kioskRepository.touchDeviceSync(device.id, device.organizationId);
      } else {
        // 2. Otherwise require an authenticated tenant session with attendance.create permission (blocks viewer scraping)
        const session = await getSession();
        const sessionTenantId = getTenantId(session);
        if (!session || !sessionTenantId) {
          return createApiResponse({
            success: false,
            message:
              "Unauthorized: kiosk sync requires an authorized tenant session or provisioned kiosk device key",
            status: 401,
          });
        }
        if (PermissionService.cannot(session, "attendance.create")) {
          return createApiResponse({
            success: false,
            message: "Forbidden: insufficient permissions to initialize kiosk sync",
            status: 403,
          });
        }
        orgId = sessionTenantId;
        kioskId = `session_${session.userId.slice(0, 8)}`;
      }

      const config = await kioskRepository.getOrganizationKioskConfig(orgId);
      if (!config || config.status === "suspended") {
        return createApiResponse({
          success: false,
          message: "Organization not found or suspended",
          status: 404,
        });
      }

      const { profiles, sites } = await kioskRepository.getKioskSyncPayload(orgId, allowedSiteId);

      const kioskToken = await signKioskToken({
        organizationId: orgId,
        kioskId,
        allowedSiteId,
      });

      return createApiResponse({
        success: true,
        message: "Kiosk synchronized successfully",
        data: {
          kioskToken,
          kioskId,
          allowedSiteId: allowedSiteId ?? null,
          config: {
            id: config.id,
            name: config.name,
            timezone: config.timezone,
            allowMultiplePunches: config.allowMultiplePunches,
            minimumPunchGapMinutes: config.minimumPunchGapMinutes,
            autoCheckout: config.autoCheckout,
            autoCheckoutTime: config.autoCheckoutTime,
            gracePeriodMinutes: config.gracePeriodMinutes,
            lateAfterTime: config.lateAfterTime,
            faceMatchThreshold: config.faceMatchThreshold,
            faceLightingThreshold: config.faceLightingThreshold,
            faceMinSize: config.faceMinSize,
            attendanceFaceEnabled: config.attendanceFaceEnabled,
            attendancePinFallbackEnabled: config.attendancePinFallbackEnabled,
          },
          sites,
          profiles,
        },
      });
    } catch (error) {
      return handleApiError(error, "Failed to synchronize kiosk data", "GET /api/attendance/kiosk-sync");
    }
  });
}
