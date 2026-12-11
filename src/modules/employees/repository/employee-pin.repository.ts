import { db } from "@/db";
import { attendanceCredentials } from "@/db/schema";
import { and, eq } from "drizzle-orm";

export const employeePinRepository = {
  async findByEmployee(organizationId: string, employeeId: string) {
    const [cred] = await db
      .select()
      .from(attendanceCredentials)
      .where(
        and(
          eq(attendanceCredentials.organizationId, organizationId),
          eq(attendanceCredentials.employeeId, employeeId)
        )
      )
      .limit(1);
    return cred ?? null;
  },

  async create(data: {
    organizationId: string;
    employeeId: string;
    pinHash: string;
    enabled: boolean;
  }) {
    const [created] = await db
      .insert(attendanceCredentials)
      .values({
        organizationId: data.organizationId,
        employeeId: data.employeeId,
        pinHash: data.pinHash,
        enabled: data.enabled,
      })
      .returning();
    return created;
  },

  async update(
    id: string,
    organizationId: string,
    data: {
      pinHash?: string | null;
      enabled?: boolean;
      resetLockout?: boolean;
    }
  ) {
    const updates: Partial<typeof attendanceCredentials.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (data.pinHash !== undefined) updates.pinHash = data.pinHash;
    if (data.enabled !== undefined) updates.enabled = data.enabled;
    if (data.resetLockout) {
      updates.failedAttempts = 0;
      updates.lockedUntil = null;
    }

    const [updated] = await db
      .update(attendanceCredentials)
      .set(updates)
      .where(
        and(
          eq(attendanceCredentials.id, id),
          eq(attendanceCredentials.organizationId, organizationId)
        )
      )
      .returning();
    return updated ?? null;
  },
};
