import { NextRequest } from "next/server";
import { getSession, getTenantId, verifyKioskToken } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { isAllowed } from "@/lib/rate-limit";
import { createApiResponse } from "@/lib/api-response";
import { AttendanceEngine } from "@/modules/attendance-engine";
import { parseJsonBody, handleApiError } from "@/lib/api-helpers";
import type { LivenessMetadata } from "@/modules/attendance-engine/types";

const ALLOWED_KIOSK_AUTH_METHODS = new Set(["FACE", "PIN"]);

export async function POST(req: NextRequest) {
  const requestId = "req_" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);

  return logger.track(`POST /api/attendance/punch [${requestId}]`, async () => {
    try {
      const ipAddress =
        req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        req.headers.get("x-real-ip") ??
        "127.0.0.1";

      const bodyResult = await parseJsonBody<Record<string, unknown>>(req);
      if (bodyResult.error) return bodyResult.error;
      const body = bodyResult.data;

      // Resolve Trusted Security Context (strict kiosk token separation)
      let trustedOrgId: string | null = null;
      let allowedSiteId: string | undefined = undefined;
      let kioskId: string | undefined = undefined;

      const session = await getSession();
      const sessionTenantId = getTenantId(session);
      if (sessionTenantId) {
        trustedOrgId = sessionTenantId;
      } else if (typeof body.kioskToken === "string" && body.kioskToken) {
        const kioskPayload = await verifyKioskToken(body.kioskToken);
        if (kioskPayload) {
          trustedOrgId = kioskPayload.organizationId;
          allowedSiteId = kioskPayload.allowedSiteId;
          kioskId = kioskPayload.kioskId;
        } else {
          return createApiResponse({
            success: false,
            requestId,
            message: "Invalid or expired kiosk token",
            errors: { code: "INVALID_KIOSK_TOKEN" },
            status: 401,
          });
        }
      }

      if (!trustedOrgId) {
        return createApiResponse({
          success: false,
          requestId,
          message: "Unauthorized: missing trusted kiosk or session context",
          errors: { code: "UNAUTHORIZED" },
          status: 401,
        });
      }

      // Rate limit: higher burst per provisioned kioskId (120/min) vs browser IP (30/min)
      const rateKey = kioskId ? `punch:kiosk:${kioskId}` : `punch:ip:${ipAddress}`;
      const rateLimit = kioskId ? 120 : 30;
      if (!isAllowed(rateKey, rateLimit, 60 * 1000)) {
        return createApiResponse({
          success: false,
          requestId,
          message: "Too many punch requests. Please wait a moment and try again.",
          errors: { code: "RATE_LIMITED" },
          status: 429,
        });
      }

      // Enforce zero-trust authMethod boundary
      const requestedMethod =
        typeof body.authMethod === "string" ? body.authMethod.toUpperCase() : "FACE";
      if (!ALLOWED_KIOSK_AUTH_METHODS.has(requestedMethod)) {
        return createApiResponse({
          success: false,
          requestId,
          message: "Forbidden: unsupported authentication method for kiosk punch",
          errors: { code: "UNSUPPORTED_AUTH_METHOD" },
          status: 403,
        });
      }

      const rawLiveness =
        body.liveness && typeof body.liveness === "object"
          ? (body.liveness as Record<string, unknown>)
          : undefined;
      const liveness: LivenessMetadata | undefined = rawLiveness
        ? {
            verified: Boolean(rawLiveness.verified),
            challengeType:
              rawLiveness.challengeType === "BLINK" ||
              rawLiveness.challengeType === "HEAD_MOTION" ||
              rawLiveness.challengeType === "MULTI_FRAME_VARIANCE"
                ? rawLiveness.challengeType
                : undefined,
            frameVariance:
              typeof rawLiveness.frameVariance === "number"
                ? rawLiveness.frameVariance
                : undefined,
            blinkDetected:
              typeof rawLiveness.blinkDetected === "boolean"
                ? rawLiveness.blinkDetected
                : undefined,
            faceCount:
              typeof rawLiveness.faceCount === "number" ? rawLiveness.faceCount : undefined,
          }
        : undefined;

      const input = {
        clientEventId: typeof body.clientEventId === "string" ? body.clientEventId : "",
        kioskToken: typeof body.kioskToken === "string" ? body.kioskToken : undefined,
        employeeCode:
          requestedMethod === "PIN" && typeof body.employeeCode === "string"
            ? body.employeeCode
            : undefined,
        descriptor: Array.isArray(body.descriptor) ? (body.descriptor as number[]) : undefined,
        liveness,
        photoUrl: typeof body.photoUrl === "string" ? body.photoUrl : undefined,
        latitude: typeof body.latitude === "number" ? body.latitude : undefined,
        longitude: typeof body.longitude === "number" ? body.longitude : undefined,
        deviceInfo: typeof body.deviceInfo === "string" ? body.deviceInfo : undefined,
        browser: typeof body.browser === "string" ? body.browser : undefined,
        capturedAt:
          typeof body.capturedAt === "string" ? body.capturedAt : new Date().toISOString(),
        isOffline: Boolean(body.isOffline ?? false),
        authMethod: requestedMethod as "FACE" | "PIN",
        pin: typeof body.pin === "string" ? body.pin : undefined,
        faceMatchPassed: false,
      };

      if (!input.clientEventId) {
        return createApiResponse({
          success: false,
          requestId,
          message: "clientEventId is required for idempotency tracking",
          errors: { code: "MISSING_CLIENT_EVENT_ID" },
          status: 400,
        });
      }

      const trustedContext = {
        organizationId: trustedOrgId,
        kioskId,
        allowedSiteId,
        requestId,
        ipAddress,
        receivedAt: new Date(),
      };

      const result = await AttendanceEngine.processPunch(input, trustedContext);

      if (!result.success) {
        return createApiResponse({
          success: false,
          requestId,
          message: result.errorMessage || "Punch rejected by policy engine",
          data: result,
          errors: { code: result.errorCode || "PUNCH_REJECTED" },
          status: 400,
        });
      }

      return createApiResponse({
        success: true,
        requestId,
        message: "Attendance punch recorded successfully",
        data: result,
      });
    } catch (err: unknown) {
      return handleApiError(err, "Failed to process punch request", `POST /api/attendance/punch [${requestId}]`);
    }
  });
}
