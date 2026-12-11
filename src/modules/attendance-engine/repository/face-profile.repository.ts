import { db } from "@/db";
import { employees, faceProfiles } from "@/db/schema";
import { and, eq, isNull, ne } from "drizzle-orm";
import { decryptEmbedding, encryptEmbedding } from "@/lib/crypto";

export const CURRENT_FACE_MODEL_VERSION = "vladmandic-face-api-1.7.15";

export const faceProfileRepository = {
  async findEmployeeInOrg(employeeId: string, organizationId: string) {
    const [employee] = await db
      .select({
        id: employees.id,
        name: employees.name,
        employeeCode: employees.employeeCode,
        organizationId: employees.organizationId,
      })
      .from(employees)
      .where(
        and(
          eq(employees.id, employeeId),
          eq(employees.organizationId, organizationId),
          isNull(employees.deletedAt)
        )
      )
      .limit(1);
    return employee ?? null;
  },

  async findOtherActiveEmbeddings(organizationId: string, excludeEmployeeId: string) {
    const rows = await db
      .select({
        employeeId: faceProfiles.employeeId,
        embedding: faceProfiles.embedding,
      })
      .from(faceProfiles)
      .innerJoin(employees, eq(faceProfiles.employeeId, employees.id))
      .where(
        and(
          eq(faceProfiles.organizationId, organizationId),
          ne(faceProfiles.employeeId, excludeEmployeeId),
          eq(faceProfiles.isActive, true),
          isNull(faceProfiles.deletedAt),
          eq(employees.organizationId, organizationId),
          eq(employees.status, "active"),
          eq(employees.isActive, true),
          isNull(employees.deletedAt)
        )
      );

    const decoded: Array<{ employeeId: string; embedding: number[] }> = [];
    for (const row of rows) {
      const vec = decryptEmbedding(row.embedding);
      if (vec && vec.length === 128) {
        decoded.push({ employeeId: row.employeeId, embedding: vec });
      }
    }
    return decoded;
  },

  async upsertEncryptedProfile(
    organizationId: string,
    employeeId: string,
    descriptor: number[]
  ) {
    const encrypted = encryptEmbedding(descriptor);
    const now = new Date();

    return await db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: faceProfiles.id, version: faceProfiles.version })
        .from(faceProfiles)
        .where(
          and(
            eq(faceProfiles.organizationId, organizationId),
            eq(faceProfiles.employeeId, employeeId),
            eq(faceProfiles.isActive, true),
            isNull(faceProfiles.deletedAt)
          )
        );

      const nextVersion =
        existing.length > 0 ? Math.max(...existing.map((e) => e.version)) + 1 : 1;

      if (existing.length > 0) {
        await tx
          .update(faceProfiles)
          .set({ isActive: false, deletedAt: now })
          .where(
            and(
              eq(faceProfiles.organizationId, organizationId),
              eq(faceProfiles.employeeId, employeeId),
              eq(faceProfiles.isActive, true)
            )
          );
      }

      const [profile] = await tx
        .insert(faceProfiles)
        .values({
          organizationId,
          employeeId,
          embedding: encrypted,
          modelVersion: CURRENT_FACE_MODEL_VERSION,
          version: nextVersion,
          isActive: true,
        })
        .returning({
          id: faceProfiles.id,
          organizationId: faceProfiles.organizationId,
          employeeId: faceProfiles.employeeId,
          modelVersion: faceProfiles.modelVersion,
          version: faceProfiles.version,
          isActive: faceProfiles.isActive,
          createdAt: faceProfiles.createdAt,
        });

      return profile;
    });
  },

  async findSafeProfileStatus(organizationId: string, employeeId: string) {
    const [profile] = await db
      .select({
        id: faceProfiles.id,
        employeeId: faceProfiles.employeeId,
        modelVersion: faceProfiles.modelVersion,
        version: faceProfiles.version,
        isActive: faceProfiles.isActive,
        createdAt: faceProfiles.createdAt,
      })
      .from(faceProfiles)
      .where(
        and(
          eq(faceProfiles.organizationId, organizationId),
          eq(faceProfiles.employeeId, employeeId),
          eq(faceProfiles.isActive, true),
          isNull(faceProfiles.deletedAt)
        )
      )
      .limit(1);
    return profile ?? null;
  },

  async revokeProfiles(organizationId: string, employeeId: string) {
    const now = new Date();
    return await db
      .update(faceProfiles)
      .set({ isActive: false, deletedAt: now })
      .where(
        and(
          eq(faceProfiles.organizationId, organizationId),
          eq(faceProfiles.employeeId, employeeId),
          eq(faceProfiles.isActive, true)
        )
      )
      .returning({ id: faceProfiles.id });
  },
};
