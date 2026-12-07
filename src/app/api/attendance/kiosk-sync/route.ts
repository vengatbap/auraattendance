import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { db } from "@/db";
import { organizations, employees, faceProfiles, sites } from "@/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import { logger } from "@/lib/logger";
import { getSession, getTenantId, signKioskToken } from "@/lib/auth";
import { isAllowed } from "@/lib/rate-limit";

function hasValidProvisioningKey(req: NextRequest): boolean {
  const configuredKey = process.env.KIOSK_PROVISIONING_KEY;
  if (!configuredKey) return false;
  const providedKey = req.headers.get("x-kiosk-key");
  if (!providedKey) return false;
  const a = Buffer.from(configuredKey);
  const b = Buffer.from(providedKey);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  return logger.track("GET /api/attendance/kiosk-sync", async () => {
    try {
      const ipAddress =
        req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        req.headers.get("x-real-ip") ??
        "127.0.0.1";

      if (!isAllowed(`kiosk_sync:${ipAddress}`, 20, 60 * 1000)) {
        return NextResponse.json(
          {
            success: false,
            message: "Too many kiosk sync requests. Please try again later.",
            data: null,
          },
          { status: 429 }
        );
      }

      // Require either an authenticated tenant session or a valid device provisioning key
      const session = await getSession();
      const sessionTenantId = getTenantId(session);
      const provisioned = hasValidProvisioningKey(req);

      if (!sessionTenantId && !provisioned) {
        return NextResponse.json(
          {
            success: false,
            message: "Unauthorized: kiosk sync requires an authenticated tenant session or valid provisioning key",
            data: null,
          },
          { status: 401 }
        );
      }

      const { searchParams } = new URL(req.url);
      let orgId = searchParams.get("organizationId") || sessionTenantId;
      const orgSlug = searchParams.get("org");

      if (!orgId && orgSlug) {
        const [org] = await db
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.slug, orgSlug))
          .limit(1);
        if (org) orgId = org.id;
      }

      if (!orgId) {
        return NextResponse.json(
          {
            success: false,
            message: "Organization parameter is required",
            data: null,
          },
          { status: 400 }
        );
      }

      // Prevent cross-tenant biometric scraping by authenticated tenant users
      if (sessionTenantId && !provisioned && sessionTenantId !== orgId) {
        return NextResponse.json(
          {
            success: false,
            message: "Forbidden: cannot sync kiosk data for another organization",
            data: null,
          },
          { status: 403 }
        );
      }

      const [config] = await db
        .select({
          id: organizations.id,
          name: organizations.name,
          allowMultiplePunches: organizations.allowMultiplePunches,
          minimumPunchGapMinutes: organizations.minimumPunchGapMinutes,
          autoCheckout: organizations.autoCheckout,
          autoCheckoutTime: organizations.autoCheckoutTime,
          gracePeriodMinutes: organizations.gracePeriodMinutes,
          lateAfterTime: organizations.lateAfterTime,
          faceMatchThreshold: organizations.faceMatchThreshold,
        })
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .limit(1);

      if (!config) {
        return NextResponse.json(
          {
            success: false,
            message: "Organization not found",
            data: null,
          },
          { status: 404 }
        );
      }

      const [profiles, activeSites] = await Promise.all([
        db
          .select({
            employeeId: faceProfiles.employeeId,
            embedding: faceProfiles.embedding,
            name: employees.name,
            employeeCode: employees.employeeCode,
          })
          .from(faceProfiles)
          .innerJoin(employees, eq(faceProfiles.employeeId, employees.id))
          .where(
            and(
              eq(faceProfiles.organizationId, orgId),
              eq(employees.status, "active"),
              isNull(employees.deletedAt)
            )
          ),
        db
          .select({
            id: sites.id,
            name: sites.name,
            latitude: sites.latitude,
            longitude: sites.longitude,
            radius: sites.radius,
          })
          .from(sites)
          .where(
            and(
              eq(sites.organizationId, orgId),
              eq(sites.status, "active"),
              isNull(sites.deletedAt)
            )
          ),
      ]);

      const kioskToken = await signKioskToken({
        organizationId: orgId,
        kioskId: `kiosk-${orgId.slice(0, 8)}`,
      });

      return NextResponse.json({
        success: true,
        message: "Kiosk data retrieved successfully",
        data: {
          profiles,
          config,
          sites: activeSites,
          kioskToken,
        },
      });
    } catch (err: unknown) {
      const error = err as Error;
      logger.error("Failed to sync kiosk data", error);
      return NextResponse.json(
        {
          success: false,
          message: "Failed to sync kiosk data",
          data: null,
        },
        { status: 500 }
      );
    }
  });
}
