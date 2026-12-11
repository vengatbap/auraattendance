import { db } from "@/db";
import { auditLogs, organizations, users } from "@/db/schema";
import { desc, eq } from "drizzle-orm";

export const AuditService = {
  async log(data: {
    organizationId?: string | null;
    userId?: string | null;
    action: string;
    entity: string;
    entityId?: string | null;
    details?: unknown;
  }) {
    try {
      await db.insert(auditLogs).values({
        organizationId: data.organizationId ?? null,
        userId: data.userId ?? null,
        action: data.action,
        entity: data.entity,
        entityId: data.entityId ?? null,
        details: data.details ?? null,
      });
    } catch (err) {
      // Fail-silent for audit logging to not block critical business transactions, but log to stderr
      console.error("Audit log failed to write:", err);
    }
  },

  async listByOrganization(organizationId: string, limit = 100, offset = 0) {
    return db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.organizationId, organizationId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
      .offset(offset);
  },

  async listPlatform(limit = 100, offset = 0) {
    return db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entity: auditLogs.entity,
        entityId: auditLogs.entityId,
        details: auditLogs.details,
        createdAt: auditLogs.createdAt,
        organizationName: organizations.name,
        userEmail: users.email,
      })
      .from(auditLogs)
      .leftJoin(organizations, eq(auditLogs.organizationId, organizations.id))
      .leftJoin(users, eq(auditLogs.userId, users.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
      .offset(offset);
  },
};
