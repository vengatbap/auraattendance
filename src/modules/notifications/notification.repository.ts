import { db } from "@/db";
import { notifications } from "@/db/schema";
import { and, desc, eq, sql } from "drizzle-orm";

export class NotificationRepository {
  static async create(data: typeof notifications.$inferInsert) {
    const [created] = await db.insert(notifications).values(data).returning();
    return created;
  }

  static async listForUser(userId: string, organizationId: string | null, limit = 30) {
    return db
      .select()
      .from(notifications)
      .where(
        organizationId
          ? and(eq(notifications.userId, userId), eq(notifications.organizationId, organizationId))
          : eq(notifications.userId, userId)
      )
      .orderBy(desc(notifications.createdAt))
      .limit(limit);
  }

  static async countUnreadForUser(userId: string, organizationId: string | null): Promise<number> {
    const [row] = await db
      .select({ count: sql<number>`count(*)` })
      .from(notifications)
      .where(
        organizationId
          ? and(
              eq(notifications.userId, userId),
              eq(notifications.organizationId, organizationId),
              eq(notifications.isRead, false)
            )
          : and(eq(notifications.userId, userId), eq(notifications.isRead, false))
      );
    return Number(row?.count ?? 0);
  }

  static async markRead(id: string, userId: string) {
    const [updated] = await db
      .update(notifications)
      .set({ isRead: true, readAt: new Date() })
      .where(and(eq(notifications.id, id), eq(notifications.userId, userId)))
      .returning();
    return updated ?? null;
  }

  static async markAllRead(userId: string, organizationId: string | null) {
    await db
      .update(notifications)
      .set({ isRead: true, readAt: new Date() })
      .where(
        organizationId
          ? and(
              eq(notifications.userId, userId),
              eq(notifications.organizationId, organizationId),
              eq(notifications.isRead, false)
            )
          : and(eq(notifications.userId, userId), eq(notifications.isRead, false))
      );
  }
}
