import nodemailer from "nodemailer";
import { organizationRepository } from "@/modules/platform/organizations/repository/organization.repository";
import { decryptSecret, isEncryptedPayload } from "@/lib/crypto";

export interface SendEmailInput {
  organizationId?: string | null;
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export interface SendEmailResult {
  status: "SENT" | "SKIPPED" | "FAILED";
  messageId?: string;
  error?: string;
}

interface SmtpConfig {
  host: string;
  port: number;
  user?: string;
  pass?: string;
  fromEmail: string;
}

function decryptStoredSmtpPass(rawPass: unknown): string | undefined {
  if (!rawPass) return undefined;
  if (isEncryptedPayload(rawPass)) {
    return decryptSecret(rawPass, "smtp");
  }
  if (typeof rawPass === "string") {
    if (rawPass.trim().startsWith("{")) {
      try {
        const parsed = JSON.parse(rawPass);
        if (isEncryptedPayload(parsed)) {
          return decryptSecret(parsed, "smtp");
        }
      } catch {
        // Fallback to raw string
      }
    }
    return rawPass;
  }
  return undefined;
}

export class EmailService {
  static async resolveSmtpConfig(organizationId?: string | null): Promise<SmtpConfig | null> {
    // 1. Check tenant-specific SMTP configuration first
    if (organizationId) {
      const org = await organizationRepository.findById(organizationId);
      const smtp = org?.smtpSettings as Record<string, unknown> | null | undefined;
      if (smtp && typeof smtp.host === "string" && smtp.host.trim().length > 0) {
        return {
          host: smtp.host.trim(),
          port: Number(smtp.port) || 587,
          user: typeof smtp.user === "string" ? smtp.user : undefined,
          pass: decryptStoredSmtpPass(smtp.pass),
          fromEmail:
            typeof smtp.fromEmail === "string" && smtp.fromEmail.trim()
              ? smtp.fromEmail.trim()
              : process.env.SMTP_FROM || "no-reply@aura-attendance.local",
        };
      }
    }

    // 2. Fallback to platform environment SMTP configuration
    if (process.env.SMTP_HOST) {
      return {
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
        fromEmail: process.env.SMTP_FROM || "no-reply@aura-attendance.local",
      };
    }

    return null;
  }

  static async send(input: SendEmailInput): Promise<SendEmailResult> {
    try {
      const config = await this.resolveSmtpConfig(input.organizationId);
      if (!config) {
        // Safe non-fatal mode when SMTP is not yet provisioned in dev/CI
        console.info(`[EmailService] SMTP not configured; skipped delivery to ${input.to}: ${input.subject}`);
        return { status: "SKIPPED" };
      }

      const transporter = nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.port === 465,
        auth: config.user && config.pass ? { user: config.user, pass: config.pass } : undefined,
      });

      const info = await transporter.sendMail({
        from: config.fromEmail,
        to: input.to,
        subject: input.subject,
        html: input.html,
        text: input.text,
      });

      return { status: "SENT", messageId: info.messageId };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "SMTP dispatch failed";
      console.error("[EmailService] Delivery error:", msg);
      return { status: "FAILED", error: msg };
    }
  }

  static buildPasswordResetEmail(resetUrl: string): { subject: string; html: string; text: string } {
    return {
      subject: "Aura Attendance — Reset Your Password",
      text: `You requested a password reset. Open this link within 1 hour: ${resetUrl}`,
      html: `
        <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#0f172a;color:#f8fafc;border-radius:12px;">
          <h2 style="margin:0 0 12px;">Password Reset Request</h2>
          <p style="color:#cbd5e1;font-size:14px;">Click the button below to reset your Aura Attendance password. This link expires in 1 hour.</p>
          <p style="margin:24px 0;"><a href="${resetUrl}" style="background:#2563eb;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700;">Reset Password</a></p>
          <p style="color:#94a3b8;font-size:12px;">If you did not request this, you can safely ignore this email.</p>
        </div>
      `,
    };
  }

  static buildInvitationEmail(orgName: string, inviteUrl: string): { subject: string; html: string; text: string } {
    return {
      subject: `You're invited to join ${orgName} on Aura Attendance`,
      text: `You have been invited to join ${orgName}. Accept your invitation here: ${inviteUrl}`,
      html: `
        <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#0f172a;color:#f8fafc;border-radius:12px;">
          <h2 style="margin:0 0 12px;">Welcome to ${orgName}</h2>
          <p style="color:#cbd5e1;font-size:14px;">An administrator has invited you to access the ${orgName} Aura Attendance workspace.</p>
          <p style="margin:24px 0;"><a href="${inviteUrl}" style="background:#2563eb;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700;">Accept Invitation</a></p>
          <p style="color:#94a3b8;font-size:12px;">This invitation expires in 7 days.</p>
        </div>
      `,
    };
  }
}
