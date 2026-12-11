import { db } from "@/db";
import { organizations, employees, faceProfiles, sites, kioskDevices } from "@/db/schema";
import { and, eq, isNull, desc } from "drizzle-orm";
import { decryptEmbedding } from "@/lib/crypto";

export const kioskRepository = {
  async findActiveDeviceByTokenHash(tokenHash: string) {
    const [device] = await db
      .select()
      .from(kioskDevices)
      .where(
        and(
          eq(kioskDevices.tokenHash, tokenHash),
          eq(kioskDevices.isActive, true),
          isNull(kioskDevices.revokedAt)
        )
      )
      .limit(1);
    return device ?? null;
  },

  async touchDeviceSync(deviceId: string, organizationId: string) {
    await db
      .update(kioskDevices)
      .set({ lastSyncAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(kioskDevices.id, deviceId),
          eq(kioskDevices.organizationId, organizationId)
        )
      );
  },

  async listDevices(organizationId: string) {
    return db
      .select({
        id: kioskDevices.id,
        organizationId: kioskDevices.organizationId,
        siteId: kioskDevices.siteId,
        siteName: sites.name,
        name: kioskDevices.name,
        deviceCode: kioskDevices.deviceCode,
        isActive: kioskDevices.isActive,
        lastSyncAt: kioskDevices.lastSyncAt,
        revokedAt: kioskDevices.revokedAt,
        createdAt: kioskDevices.createdAt,
      })
      .from(kioskDevices)
      .leftJoin(sites, eq(kioskDevices.siteId, sites.id))
      .where(eq(kioskDevices.organizationId, organizationId))
      .orderBy(desc(kioskDevices.createdAt));
  },

  async createDevice(data: {
    organizationId: string;
    siteId?: string | null;
    name: string;
    deviceCode: string;
    tokenHash: string;
    createdBy: string;
  }) {
    const [created] = await db
      .insert(kioskDevices)
      .values({
        organizationId: data.organizationId,
        siteId: data.siteId ?? null,
        name: data.name,
        deviceCode: data.deviceCode,
        tokenHash: data.tokenHash,
        isActive: true,
        createdBy: data.createdBy,
      })
      .returning({
        id: kioskDevices.id,
        organizationId: kioskDevices.organizationId,
        siteId: kioskDevices.siteId,
        name: kioskDevices.name,
        deviceCode: kioskDevices.deviceCode,
        isActive: kioskDevices.isActive,
        createdAt: kioskDevices.createdAt,
      });
    return created;
  },

  async revokeDevice(id: string, organizationId: string) {
    const [revoked] = await db
      .update(kioskDevices)
      .set({ isActive: false, revokedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(kioskDevices.id, id),
          eq(kioskDevices.organizationId, organizationId)
        )
      )
      .returning({ id: kioskDevices.id });
    return revoked ?? null;
  },

  async getOrganizationKioskConfig(organizationId: string) {
    const [config] = await db
      .select({
        id: organizations.id,
        name: organizations.name,
        timezone: organizations.timezone,
        allowMultiplePunches: organizations.allowMultiplePunches,
        minimumPunchGapMinutes: organizations.minimumPunchGapMinutes,
        autoCheckout: organizations.autoCheckout,
        autoCheckoutTime: organizations.autoCheckoutTime,
        gracePeriodMinutes: organizations.gracePeriodMinutes,
        lateAfterTime: organizations.lateAfterTime,
        faceMatchThreshold: organizations.faceMatchThreshold,
        faceLightingThreshold: organizations.faceLightingThreshold,
        faceMinSize: organizations.faceMinSize,
        attendanceFaceEnabled: organizations.attendanceFaceEnabled,
        attendancePinFallbackEnabled: organizations.attendancePinFallbackEnabled,
        status: organizations.status,
      })
      .from(organizations)
      .where(and(eq(organizations.id, organizationId), isNull(organizations.deletedAt)))
      .limit(1);
    return config ?? null;
  },

  async getKioskSyncPayload(organizationId: string, allowedSiteId?: string | null) {
    const [profilesRows, activeSites] = await Promise.all([
      db
        .select({
          employeeId: employees.id,
          employeeCode: employees.employeeCode,
          name: employees.name,
          siteId: employees.siteId,
          embedding: faceProfiles.embedding,
        })
        .from(faceProfiles)
        .innerJoin(employees, eq(employees.id, faceProfiles.employeeId))
        .where(
          and(
            eq(faceProfiles.organizationId, organizationId),
            eq(faceProfiles.isActive, true),
            isNull(faceProfiles.deletedAt),
            eq(employees.organizationId, organizationId),
            eq(employees.status, "active"),
            eq(employees.isActive, true),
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
          allowedDevices: sites.allowedDevices,
        })
        .from(sites)
        .where(
          and(
            eq(sites.organizationId, organizationId),
            eq(sites.status, "active"),
            isNull(sites.deletedAt)
          )
        ),
    ]);

    const filteredSites = allowedSiteId
      ? activeSites.filter((s) => s.id === allowedSiteId)
      : activeSites;

    const profiles = profilesRows
      .map((row) => {
        const vec = decryptEmbedding(row.embedding);
        if (!vec || vec.length !== 128) return null;
        return {
          employeeId: row.employeeId,
          employeeCode: row.employeeCode,
          name: row.name,
          siteId: row.siteId,
          embedding: vec,
        };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);

    return { profiles, sites: filteredSites };
  },
};
