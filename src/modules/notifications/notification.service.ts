import { NotificationRepository } from "./notification.repository";
import { EmailService } from "./email.service";
import { authRepository } from "@/modules/auth/repository/auth.repository";

export class NotificationService {
  static async notifyUser(params: {
    organizationId: string | null;
    userId: string;
    title: string;
    body: string;
    category?: "LEAVE" | "APPROVAL" | "PAYROLL" | "ATTENDANCE" | "DOCUMENT_EXPIRY" | "SYSTEM";
    entityType?: string;
    entityId?: string;
    sendEmail?: boolean;
  }) {
    let emailStatus: "SKIPPED" | "SENT" | "FAILED" = "SKIPPED";
    let emailError: string | null = null;

    if (params.sendEmail) {
      const user = await authRepository.findUserById(params.userId);
      if (user?.email) {
        const res = await EmailService.send({
          organizationId: params.organizationId,
          to: user.email,
          subject: `Aura Attendance — ${params.title}`,
          text: params.body,
          html: `<div style="font-family:sans-serif;padding:20px;"><h3>${params.title}</h3><p>${params.body}</p></div>`,
        });
        emailStatus = res.status;
        emailError = res.error ?? null;
      }
    }

    return NotificationRepository.create({
      organizationId: params.organizationId,
      userId: params.userId,
      title: params.title,
      body: params.body,
      category: params.category ?? "SYSTEM",
      entityType: params.entityType ?? null,
      entityId: params.entityId ?? null,
      emailStatus,
      emailError,
    });
  }

  static async listForUser(userId: string, organizationId: string | null, limit = 30) {
    const [items, unreadCount] = await Promise.all([
      NotificationRepository.listForUser(userId, organizationId, limit),
      NotificationRepository.countUnreadForUser(userId, organizationId),
    ]);
    return { items, unreadCount };
  }

  static async markRead(id: string, userId: string) {
    return NotificationRepository.markRead(id, userId);
  }

  static async markAllRead(userId: string, organizationId: string | null) {
    await NotificationRepository.markAllRead(userId, organizationId);
  }
}
