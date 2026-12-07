import { NextRequest } from "next/server";
import { getSession, getTenantId, decrypt } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { isAllowed } from "@/lib/rate-limit";
import { createApiResponse } from "@/lib/api-response";
import { AttendanceEngine } from "@/modules/attendance-engine";

const ALLOWED_KIOSK_AUTH_METHODS = new Set(["FACE", "PIN"]);

export async function POST(req: NextRequest) {
  const requestId = "req_" + Math.random().toString(16).slice(2, 10);

  return logger.track(`POST /api/attendance/punch [${requestId}]`, async () => {
    try {
      // 1. IP-based rate limiting (10 requests/minute/IP)
      const ipAddress =
        req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        req.headers.get("x-real-ip") ??
        "127.0.0.1";

      if (!isAllowed(`punch:ip:${ipAddress}`, 10, 60 * 1000)) {
        return createApiResponse({
          success: false,
          requestId,
          message: "Too many punch requests from this IP. Please try again in a minute.",
          status: 429,
        });
      }

      // 2. Parse payload safely
      let body: Record<string, unknown>;
      try {
        body = await req.json();
      } catch {
        return createApiResponse({
          success: false,
          requestId,
          message: "Invalid JSON body",
          status: 400,
        });
      }

      // 3. Resolve Trusted Security Context
      let trustedOrgId: string | null = null;
      let allowedSiteId: string | undefined = undefined;
      let kioskId: string | undefined = undefined;

      const session = await getSession();
      const sessionTenantId = getTenantId(session);
      if (sessionTenantId) {
        trustedOrgId = sessionTenantId;
      } else if (typeof body.kioskToken === "string" && body.kioskToken) {
        const kioskPayload = await decrypt(body.kioskToken);
        if (kioskPayload && kioskPayload.organizationId) {
          trustedOrgId = kioskPayload.organizationId;
          allowedSiteId = kioskPayload.allowedSiteId as string | undefined;
          kioskId = kioskPayload.kioskId as string | undefined;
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

      // 4. Enforce zero-trust authMethod boundary (clients may never self-assert SUPERVISOR or faceMatchPassed)
      const requestedMethod = typeof body.authMethod === "string" ? body.authMethod.toUpperCase() : "FACE";
      if (!ALLOWED_KIOSK_AUTH_METHODS.has(requestedMethod)) {
        return createApiResponse({
          success: false,
          requestId,
          message: "Forbidden: unsupported authentication method for kiosk punch",
          status: 403,
        });
      }

      const input = {
        clientEventId: typeof body.clientEventId === "string" ? body.clientEventId : "",
        kioskToken: typeof body.kioskToken === "string" ? body.kioskToken : undefined,
        employeeCode: typeof body.employeeCode === "string" ? body.employeeCode : undefined,
        descriptor: Array.isArray(body.descriptor) ? (body.descriptor as number[]) : undefined,
        photoUrl: typeof body.photoUrl === "string" ? body.photoUrl : undefined,
        latitude: typeof body.latitude === "number" ? body.latitude : undefined,
        longitude: typeof body.longitude === "number" ? body.longitude : undefined,
        deviceInfo: typeof body.deviceInfo === "string" ? body.deviceInfo : undefined,
        browser: typeof body.browser === "string" ? body.browser : undefined,
        capturedAt: typeof body.capturedAt === "string" ? body.capturedAt : new Date().toISOString(),
        isOffline: Boolean(body.isOffline ?? false),
        authMethod: requestedMethod as "FACE" | "PIN",
        pin: typeof body.pin === "string" ? body.pin : undefined,
        // Never trust client-supplied faceMatchPassed over HTTP; descriptor must be verified server-side
        faceMatchPassed: false,
      };

      if (!input.clientEventId) {
        return createApiResponse({
          success: false,
          requestId,
          message: "clientEventId is required for idempotency tracking",
          status: 400,
        });
      }

      // 5. Invoke the Attendance Engine pipeline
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
      const error = err as Error;
      logger.error("Punch request processing error", error);
      return createApiResponse({
        success: false,
        requestId,
        message: "Failed to process punch request",
        status: 500,
      });
    }
  });
}
