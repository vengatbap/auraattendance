import { db, type DbClient } from "@/db";
import { users, sessions, loginHistory, organizations, userInvitations } from "@/db/schema";
import { eq, and, lte, gt, desc, isNull, ne } from "drizzle-orm";
import { ConflictError, NotFoundError } from "@/lib/errors";

const safeUserColumns = {
  id: users.id,
  organizationId: users.organizationId,
  email: users.email,
  name: users.name,
  role: users.role,
  isPlatformUser: users.isPlatformUser,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
  version: users.version,
};

export const authRepository = {
  async findUserById(id: string) {
    const results = await db
      .select()
      .from(users)
      .where(and(eq(users.id, id), isNull(users.deletedAt)))
      .limit(1);
    return results[0] ?? null;
  },

  async findUserByEmail(email: string) {
    const results = await db
      .select()
      .from(users)
      .where(and(eq(users.email, email), isNull(users.deletedAt)))
      .limit(1);
    return results[0] ?? null;
  },

  async findAnyUserByEmail(email: string) {
    const results = await db.select().from(users).where(eq(users.email, email)).limit(1);
    return results[0] ?? null;
  },

  async findUserByResetToken(tokenHash: string) {
    const results = await db
      .select()
      .from(users)
      .where(and(eq(users.resetPasswordToken, tokenHash), isNull(users.deletedAt)))
      .limit(1);
    return results[0] ?? null;
  },

  async findOrganizationById(id: string) {
    const results = await db
      .select()
      .from(organizations)
      .where(and(eq(organizations.id, id), isNull(organizations.deletedAt)))
      .limit(1);
    return results[0] ?? null;
  },

  async findOrganizationBySlug(slug: string) {
    const results = await db
      .select()
      .from(organizations)
      .where(eq(organizations.slug, slug))
      .limit(1);
    return results[0] ?? null;
  },

  async createUser(
    data: {
      organizationId: string | null;
      email: string;
      passwordHash: string;
      role: "super_admin" | "admin" | "manager" | "viewer";
      name: string;
    },
    dbClient: DbClient = db
  ) {
    const [result] = await dbClient
      .insert(users)
      .values({
        organizationId: data.organizationId,
        email: data.email,
        passwordHash: data.passwordHash,
        role: data.role,
        name: data.name,
      })
      .returning();
    return result;
  },

  async signupOrganizationWithOwner(data: {
    organizationName: string;
    organizationSlug: string;
    ownerName: string;
    ownerEmail: string;
    passwordHash: string;
  }) {
    return await db.transaction(async (tx) => {
      const [org] = await tx
        .insert(organizations)
        .values({
          name: data.organizationName,
          slug: data.organizationSlug,
          subscriptionPlan: "trial",
          trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        })
        .returning();

      const [owner] = await tx
        .insert(users)
        .values({
          organizationId: org.id,
          email: data.ownerEmail,
          passwordHash: data.passwordHash,
          role: "admin",
          name: data.ownerName,
        })
        .returning();

      return { org, owner };
    });
  },

  async acceptInvitationAndCreateUser(data: {
    invitationId: string;
    organizationId: string;
    email: string;
    name: string;
    passwordHash: string;
  }) {
    return await db.transaction(async (tx) => {
      const [updatedInv] = await tx
        .update(userInvitations)
        .set({ status: "accepted" })
        .where(
          and(
            eq(userInvitations.id, data.invitationId),
            eq(userInvitations.status, "pending")
          )
        )
        .returning();

      if (!updatedInv) {
        throw new ConflictError("This invitation has already been accepted or cancelled");
      }

      const [newUser] = await tx
        .insert(users)
        .values({
          organizationId: data.organizationId,
          email: data.email,
          passwordHash: data.passwordHash,
          role: "admin",
          name: data.name,
        })
        .returning();

      return { newUser, inv: updatedInv };
    });
  },

  async updateUser(id: string, data: Partial<typeof users.$inferInsert>) {
    const current = await this.findUserById(id);
    if (!current) throw new NotFoundError("User not found");
    const currentVersion = current.version ?? 1;

    const [result] = await db
      .update(users)
      .set({
        ...data,
        version: currentVersion + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(users.id, id),
          eq(users.version, currentVersion),
          isNull(users.deletedAt)
        )
      )
      .returning();

    if (!result) {
      throw new ConflictError("Concurrent modification detected. Please reload and try again.");
    }
    return result;
  },

  async createSession(data: { userId: string; organizationId: string | null; token: string; expiresAt: Date }) {
    const [result] = await db
      .insert(sessions)
      .values({
        userId: data.userId,
        organizationId: data.organizationId,
        token: data.token,
        expiresAt: data.expiresAt,
      })
      .returning();
    return result;
  },

  async findActiveSessionWithUser(tokenHash: string) {
    const now = new Date();
    const results = await db
      .select({
        sessionId: sessions.id,
        userId: users.id,
        userRole: users.role,
        isPlatformUser: users.isPlatformUser,
        organizationId: users.organizationId,
        orgStatus: organizations.status,
        orgDeletedAt: organizations.deletedAt,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .leftJoin(organizations, eq(users.organizationId, organizations.id))
      .where(
        and(
          eq(sessions.token, tokenHash),
          gt(sessions.expiresAt, now),
          isNull(users.deletedAt)
        )
      )
      .limit(1);

    const row = results[0];
    if (!row) return null;

    if (!row.isPlatformUser && row.organizationId) {
      if (row.orgDeletedAt !== null || row.orgStatus === "suspended") {
        return null;
      }
    }

    return row;
  },

  async findSessionByToken(token: string) {
    const results = await db.select().from(sessions).where(eq(sessions.token, token)).limit(1);
    return results[0] ?? null;
  },

  async deleteSessionByToken(token: string) {
    await db.delete(sessions).where(eq(sessions.token, token));
  },

  async deleteAllUserSessions(userId: string) {
    await db.delete(sessions).where(eq(sessions.userId, userId));
  },

  async deleteExpiredSessions(userId: string) {
    await db
      .delete(sessions)
      .where(and(eq(sessions.userId, userId), lte(sessions.expiresAt, new Date())));
  },

  async logLogin(data: { userId: string; organizationId: string | null; ipAddress: string | null; userAgent: string | null; status: "success" | "failed" }) {
    const [result] = await db
      .insert(loginHistory)
      .values({
        userId: data.userId,
        organizationId: data.organizationId,
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
        status: data.status,
      })
      .returning();
    return result;
  },

  async getLoginHistory(organizationId: string, limit = 50) {
    return db
      .select({
        id: loginHistory.id,
        userId: loginHistory.userId,
        userName: users.name,
        userEmail: users.email,
        ipAddress: loginHistory.ipAddress,
        userAgent: loginHistory.userAgent,
        status: loginHistory.status,
        timestamp: loginHistory.timestamp,
      })
      .from(loginHistory)
      .innerJoin(users, eq(users.id, loginHistory.userId))
      .where(eq(loginHistory.organizationId, organizationId))
      .orderBy(desc(loginHistory.timestamp))
      .limit(limit);
  },

  async listTenantAdmins(organizationId: string, limit = 100, offset = 0) {
    return db
      .select(safeUserColumns)
      .from(users)
      .where(
        and(
          eq(users.organizationId, organizationId),
          ne(users.isPlatformUser, true),
          isNull(users.deletedAt)
        )
      )
      .orderBy(desc(users.createdAt))
      .limit(limit)
      .offset(offset);
  },

  async findSafeUserById(id: string) {
    const [row] = await db
      .select(safeUserColumns)
      .from(users)
      .where(and(eq(users.id, id), isNull(users.deletedAt)))
      .limit(1);
    return row ?? null;
  },

  async createSafeAdminUser(data: {
    organizationId: string;
    email: string;
    name: string;
    passwordHash: string;
    role: "admin" | "manager" | "viewer";
  }) {
    const [created] = await db
      .insert(users)
      .values({
        organizationId: data.organizationId,
        email: data.email,
        name: data.name,
        passwordHash: data.passwordHash,
        role: data.role,
        isPlatformUser: false,
        version: 1,
      })
      .returning(safeUserColumns);
    return created;
  },

  async updateSafeAdminUser(
    id: string,
    currentVersion: number,
    data: Partial<typeof users.$inferInsert>,
    revokeSessions = false
  ) {
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(users)
        .set({
          ...data,
          updatedAt: new Date(),
          version: currentVersion + 1,
        })
        .where(
          and(
            eq(users.id, id),
            eq(users.version, currentVersion),
            isNull(users.deletedAt)
          )
        )
        .returning(safeUserColumns);

      if (!updated) {
        throw new ConflictError(
          "Concurrent update detected. User record has been modified by another process. Please reload and try again."
        );
      }

      if (revokeSessions) {
        await tx.delete(sessions).where(eq(sessions.userId, id));
      }

      return updated;
    });
  },

  async archiveAdminUser(id: string, currentVersion: number) {
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          deletedAt: new Date(),
          updatedAt: new Date(),
          version: currentVersion + 1,
        })
        .where(and(eq(users.id, id), isNull(users.deletedAt)));

      await tx.delete(sessions).where(eq(sessions.userId, id));
    });
  },
};
