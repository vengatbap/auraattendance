import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId, verifyKioskToken } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { isAllowed } from "@/lib/rate-limit";
import { createApiResponse } from "@/lib/api-response";
import { parseJsonBody, handleApiError } from "@/lib/api-helpers";
import { FeatureService, FeatureRegistry } from "@/lib/features";
import { OfflineSyncService, PunchInput } from "@/modules/attendance-engine";

const offlinePunchSchema = z.object({
  clientEventId: z.string().min(1).max(255),
  descriptor: z.array(z.number().finite()).length(128),
  photoUrl: z.string().optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  deviceInfo: z.string().optional(),
  browser: z.string().optional(),
  capturedAt: z.string().min(1),
});

const syncBatchSchema = z.object({
  kioskToken: z.string().optional(),
  punches: z.array(offlinePunchSchema).min(1).max(50),
});

export async function POST(req: NextRequest) {
  const requestId = "req_" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);

  return logger.track(`POST /api/attendance/sync [${requestId}]`, async () => {
    try {
      const ipAddress =
        req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        req.headers.get("x-real-ip") ??
        "127.0.0.1";

      const bodyResult = await parseJsonBody(req);
      if (bodyResult.error) return bodyResult.error;

      const parsed = syncBatchSchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return createApiResponse({
          success: false,
          requestId,
          message: "Invalid offline sync payload",
          errors: parsed.error.issues,
          status: 400,
        });
      }

      const { kioskToken, punches } = parsed.data;

      let trustedOrgId: string | null = null;
      let allowedSiteId: string | undefined = undefined;
      let kioskId: string | undefined = undefined;

      const session = await getSession();
      const sessionTenantId = getTenantId(session);
      if (sessionTenantId) {
        trustedOrgId = sessionTenantId;
      } else if (kioskToken) {
        const kioskPayload = await verifyKioskToken(kioskToken);
        if (kioskPayload) {
          trustedOrgId = kioskPayload.organizationId;
          allowedSiteId = kioskPayload.allowedSiteId;
          kioskId = kioskPayload.kioskId;
        } else {
          return createApiResponse({
            success: false,
            requestId,
            message: "Invalid or expired kiosk token",
            status: 401,
          });
        }
      }

      if (!trustedOrgId) {
        return createApiResponse({
          success: false,
          requestId,
          message: "Unauthorized: missing trusted kiosk or session context",
          status: 401,
        });
      }

      const rateKey = kioskId ? `sync:kiosk:${kioskId}` : `sync:ip:${ipAddress}`;
      if (!isAllowed(rateKey, 20, 60 * 1000)) {
        return createApiResponse({
          success: false,
          requestId,
          message: "Too many sync requests. Please retry shortly.",
          status: 429,
        });
      }

      const offlineEnabled = await FeatureService.isEnabled(trustedOrgId, FeatureRegistry.OFFLINE);
      if (!offlineEnabled) {
        return createApiResponse({
          success: false,
          requestId,
          message: "Forbidden: offline attendance sync is disabled for this organization",
          status: 403,
        });
      }

      const inputs: PunchInput[] = punches.map((p) => ({
        clientEventId: p.clientEventId,
        descriptor: p.descriptor,
        photoUrl: p.photoUrl,
        latitude: p.latitude,
        longitude: p.longitude,
        deviceInfo: p.deviceInfo,
        browser: p.browser,
        capturedAt: p.capturedAt,
        authMethod: "FACE",
        isOffline: true,
        faceMatchPassed: false,
      }));

      const syncSummary = await OfflineSyncService.syncBatch(inputs, {
        organizationId: trustedOrgId,
        kioskId,
        allowedSiteId,
        ipAddress,
        receivedAt: new Date(),
      });

      return createApiResponse({
        success: true,
        requestId,
        message: "Offline sync batch processed",
        data: syncSummary,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to process offline sync batch", `POST /api/attendance/sync [${requestId}]`);
    }
  });
}
