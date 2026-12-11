import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { EmailService } from "@/modules/notifications/email.service";
import { authRepository } from "../repository/auth.repository";
import { mapToUserDTO, UserDTO } from "../types";
import {
  AuthenticationError,
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { loginSession, logoutSession } from "@/lib/auth";
import { hashToken } from "@/lib/crypto";
import { AuditService } from "@/modules/audit/service/audit.service";
import { invitationRepository } from "@/modules/invitations/repository/invitation.repository";
import type { UserRole } from "@/modules/permissions/types";

export const authService = {
  async login(
    email: string,
    password: string,
    clientInfo: { ipAddress: string | null; userAgent: string | null }
  ): Promise<UserDTO & { isPlatformUser: boolean }> {
    const user = await authRepository.findUserByEmail(email);

    if (!user) {
      throw new AuthenticationError("Invalid credentials");
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);

    if (!isMatch) {
      await authRepository.logLogin({
        userId: user.id,
        organizationId: user.organizationId,
        ipAddress: clientInfo.ipAddress,
        userAgent: clientInfo.userAgent,
        status: "failed",
      });
      throw new AuthenticationError("Invalid credentials");
    }

    // Tenant Suspension, Deletion, and Trial Checks
    if (!user.isPlatformUser && user.organizationId) {
      const org = await authRepository.findOrganizationById(user.organizationId);

      if (!org) {
        throw new AuthorizationError("Organization not found or has been archived.");
      }

      if (org.status === "suspended") {
        throw new AuthorizationError("Your organization has been suspended. Please contact support.");
      }

      if (org.subscriptionPlan === "trial" && org.trialEndsAt && new Date() > new Date(org.trialEndsAt)) {
        throw new AuthorizationError("Your organization's trial period has expired. Please upgrade.");
      }
    }

    await authRepository.logLogin({
      userId: user.id,
      organizationId: user.organizationId,
      ipAddress: clientInfo.ipAddress,
      userAgent: clientInfo.userAgent,
      status: "success",
    });

    await authRepository.deleteExpiredSessions(user.id);

    await loginSession(
      user.id,
      user.role as UserRole,
      user.organizationId,
      user.isPlatformUser
    );

    return {
      ...mapToUserDTO(user),
      isPlatformUser: user.isPlatformUser,
    };
  },

  async signup(data: {
    organizationName: string;
    organizationSlug: string;
    ownerName: string;
    ownerEmail: string;
    ownerPassword: string;
  }) {
    const existingOrg = await authRepository.findOrganizationBySlug(data.organizationSlug);
    if (existingOrg) {
      throw new ConflictError("Company slug is already in use.");
    }

    const existingUser = await authRepository.findAnyUserByEmail(data.ownerEmail);
    if (existingUser) {
      throw new ConflictError("Email address is already in use.");
    }

    const passwordHash = await bcrypt.hash(data.ownerPassword, 12);
    const result = await authRepository.signupOrganizationWithOwner({
      organizationName: data.organizationName,
      organizationSlug: data.organizationSlug,
      ownerName: data.ownerName,
      ownerEmail: data.ownerEmail,
      passwordHash,
    });

    await AuditService.log({
      organizationId: result.org.id,
      userId: result.owner.id,
      action: "organization_signup",
      entity: "organization",
      entityId: result.org.id,
      details: { orgName: data.organizationName, ownerEmail: data.ownerEmail },
    });

    await loginSession(result.owner.id, result.owner.role as UserRole, result.org.id, false);
    return result;
  },

  async acceptInvitation(data: { token: string; name: string; password: string }) {
    const tokenHash = hashToken(data.token);
    // Support hashed tokens (new) and legacy plaintext tokens during transition
    const inv =
      (await invitationRepository.findByToken(tokenHash)) ??
      (await invitationRepository.findByToken(data.token));

    if (!inv) {
      throw new NotFoundError("Invitation token is invalid");
    }

    if (inv.status !== "pending") {
      throw new ValidationError("This invitation has already been accepted or cancelled");
    }

    if (inv.expiresAt < new Date()) {
      await invitationRepository.updateStatus(inv.id, "expired");
      throw new ValidationError("This invitation token has expired");
    }

    const existingUser = await authRepository.findAnyUserByEmail(inv.email);
    if (existingUser) {
      throw new ConflictError("An account with this email address already exists");
    }

    const passwordHash = await bcrypt.hash(data.password, 12);
    const result = await authRepository.acceptInvitationAndCreateUser({
      invitationId: inv.id,
      organizationId: inv.organizationId,
      email: inv.email,
      name: data.name,
      passwordHash,
    });

    await AuditService.log({
      organizationId: result.inv.organizationId,
      userId: result.newUser.id,
      action: "accept_invitation",
      entity: "user_invitation",
      entityId: result.inv.id,
      details: { email: result.inv.email },
    });

    await loginSession(result.newUser.id, result.newUser.role as UserRole, result.newUser.organizationId, false);
    return result;
  },

  async getCurrentUser(userId: string) {
    const user = await authRepository.findUserById(userId);
    if (!user) throw new NotFoundError("User not found");
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      isPlatformUser: user.isPlatformUser,
      organizationId: user.organizationId,
      createdAt: user.createdAt,
    };
  },

  async updateProfile(userId: string, organizationId: string | null, data: { name: string }) {
    const updated = await authRepository.updateUser(userId, { name: data.name.trim() });
    await AuditService.log({
      organizationId,
      userId,
      action: "PROFILE_UPDATED",
      entity: "users",
      entityId: userId,
      details: { name: updated.name },
    });
    return {
      id: updated.id,
      email: updated.email,
      name: updated.name,
      role: updated.role,
      isPlatformUser: updated.isPlatformUser,
      organizationId: updated.organizationId,
      createdAt: updated.createdAt,
    };
  },

  async registerOwner(data: {
    organizationId: string;
    email: string;
    name: string;
    password: string;
  }): Promise<UserDTO> {
    const existing = await authRepository.findAnyUserByEmail(data.email);
    if (existing) {
      throw new ValidationError("An administrator account already exists with this email address");
    }

    const passwordHash = await bcrypt.hash(data.password, 12);
    const user = await authRepository.createUser({
      organizationId: data.organizationId,
      email: data.email,
      passwordHash,
      role: "super_admin",
      name: data.name,
    });

    return mapToUserDTO(user);
  },

  async registerAdminFromInvite(data: {
    organizationId: string;
    email: string;
    name: string;
    password: string;
  }): Promise<UserDTO> {
    const existing = await authRepository.findAnyUserByEmail(data.email);
    if (existing) {
      throw new ValidationError("An administrator account already exists with this email address");
    }

    const passwordHash = await bcrypt.hash(data.password, 12);
    const user = await authRepository.createUser({
      organizationId: data.organizationId,
      email: data.email,
      passwordHash,
      role: "admin",
      name: data.name,
    });

    return mapToUserDTO(user);
  },

  async forgotPassword(email: string): Promise<string> {
    const user = await authRepository.findUserByEmail(email);
    if (!user) {
      return "";
    }

    const rawToken = randomBytes(32).toString("hex");
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);

    await authRepository.updateUser(user.id, {
      resetPasswordToken: tokenHash,
      resetPasswordExpiresAt: expiresAt,
    });

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
    const resetUrl = `${appUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
    const emailPayload = EmailService.buildPasswordResetEmail(resetUrl);
    await EmailService.send({
      organizationId: user.organizationId,
      to: user.email,
      ...emailPayload,
    });

    return rawToken;
  },

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const tokenHash = hashToken(token);
    const user = await authRepository.findUserByResetToken(tokenHash);
    if (!user || !user.resetPasswordExpiresAt || user.resetPasswordExpiresAt < new Date()) {
      throw new ValidationError("Password reset token is invalid or has expired");
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await authRepository.updateUser(user.id, {
      passwordHash,
      resetPasswordToken: null,
      resetPasswordExpiresAt: null,
    });

    // Revoke all existing sessions after password reset
    await authRepository.deleteAllUserSessions(user.id);

    await AuditService.log({
      organizationId: user.organizationId,
      userId: user.id,
      action: "PASSWORD_RESET",
      entity: "users",
      entityId: user.id,
      details: { sessionsRevoked: true },
    });
  },

  async changePassword(userId: string, current: string, newPass: string): Promise<void> {
    const user = await authRepository.findUserById(userId);
    if (!user) throw new NotFoundError("User not found");

    const isMatch = await bcrypt.compare(current, user.passwordHash);
    if (!isMatch) {
      throw new ValidationError("Current password does not match");
    }

    const passwordHash = await bcrypt.hash(newPass, 12);
    await authRepository.updateUser(userId, { passwordHash });
    await authRepository.deleteAllUserSessions(userId);

    await AuditService.log({
      organizationId: user.organizationId,
      userId: user.id,
      action: "PASSWORD_CHANGED",
      entity: "users",
      entityId: user.id,
      details: { sessionsRevoked: true },
    });
  },

  async establishSession(
    userId: string,
    role: UserRole,
    organizationId: string | null
  ) {
    await loginSession(userId, role, organizationId);
  },

  async removeSession() {
    await logoutSession();
  },
};
