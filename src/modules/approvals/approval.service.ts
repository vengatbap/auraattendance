import { db } from "@/db";
import {
  approvalPolicies,
  approvalRequests,
  approvalSteps,
  type ApprovalPolicyLevel,
} from "@/db/schema";
import { and, desc, eq } from "drizzle-orm";
import { AppError, AuthorizationError, ConflictError, NotFoundError } from "@/lib/errors";
import { AuditService } from "@/modules/audit/service/audit.service";
import { NotificationService } from "@/modules/notifications/notification.service";

const DEFAULT_POLICY_LEVELS: ApprovalPolicyLevel[] = [
  { level: 1, label: "Reporting Manager", approverRole: "manager", escalateAfterHours: 48 },
  { level: 2, label: "HR / Organization Admin", approverRole: "admin", escalateAfterHours: 72 },
];

export class ApprovalService {
  static async listPolicies(organizationId: string) {
    return db
      .select()
      .from(approvalPolicies)
      .where(eq(approvalPolicies.organizationId, organizationId))
      .orderBy(approvalPolicies.entityType);
  }

  static async upsertPolicy(params: {
    organizationId: string;
    entityType: "LEAVE" | "ATTENDANCE_ADJUSTMENT" | "OVERTIME" | "SHIFT_SWAP" | "PROFILE_CHANGE";
    name: string;
    levels: ApprovalPolicyLevel[];
    userId: string;
  }) {
    if (params.levels.length === 0 || params.levels.length > 5) {
      throw new AppError("Approval policy must have between 1 and 5 levels", 400, "INVALID_POLICY_LEVELS");
    }

    const normalized = params.levels.map((l, idx) => ({
      level: idx + 1,
      label: l.label.trim() || `Level ${idx + 1}`,
      approverRole: l.approverRole,
      escalateAfterHours: l.escalateAfterHours ?? 48,
    }));

    const [existing] = await db
      .select()
      .from(approvalPolicies)
      .where(
        and(
          eq(approvalPolicies.organizationId, params.organizationId),
          eq(approvalPolicies.entityType, params.entityType)
        )
      )
      .limit(1);

    const saved = existing
      ? (
          await db
            .update(approvalPolicies)
            .set({ name: params.name, levels: normalized, updatedAt: new Date(), isActive: true })
            .where(eq(approvalPolicies.id, existing.id))
            .returning()
        )[0]
      : (
          await db
            .insert(approvalPolicies)
            .values({
              organizationId: params.organizationId,
              entityType: params.entityType,
              name: params.name,
              levels: normalized,
              createdBy: params.userId,
            })
            .returning()
        )[0];

    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.userId,
      action: "APPROVAL_POLICY_SAVED",
      entity: "approval_policies",
      entityId: saved.id,
      details: { entityType: params.entityType, levelCount: normalized.length },
    });

    return saved;
  }

  static async listRequests(organizationId: string, status?: string) {
    return db.query.approvalRequests.findMany({
      where: status
        ? and(eq(approvalRequests.organizationId, organizationId), eq(approvalRequests.status, status))
        : eq(approvalRequests.organizationId, organizationId),
      orderBy: [desc(approvalRequests.createdAt)],
      with: {
        steps: true,
        employee: true,
        requester: true,
      },
      limit: 100,
    });
  }

  static async createRequest(params: {
    organizationId: string;
    entityType: "LEAVE" | "ATTENDANCE_ADJUSTMENT" | "OVERTIME" | "SHIFT_SWAP" | "PROFILE_CHANGE";
    entityId: string;
    requesterUserId: string;
    employeeId?: string | null;
    title: string;
    summary?: string;
    metadata?: Record<string, unknown>;
  }) {
    const result = await db.transaction(async (tx) => {
      const [policy] = await tx
        .select()
        .from(approvalPolicies)
        .where(
          and(
            eq(approvalPolicies.organizationId, params.organizationId),
            eq(approvalPolicies.entityType, params.entityType),
            eq(approvalPolicies.isActive, true)
          )
        )
        .limit(1);

      const levels = policy?.levels?.length ? policy.levels : DEFAULT_POLICY_LEVELS;

      const [reqRecord] = await tx
        .insert(approvalRequests)
        .values({
          organizationId: params.organizationId,
          policyId: policy?.id ?? null,
          entityType: params.entityType,
          entityId: params.entityId,
          requesterUserId: params.requesterUserId,
          employeeId: params.employeeId ?? null,
          title: params.title,
          summary: params.summary ?? null,
          currentLevel: 1,
          totalLevels: levels.length,
          status: "PENDING",
          metadata: params.metadata ?? {},
        })
        .returning();

      const stepsToInsert = levels.map((lvl) => ({
        organizationId: params.organizationId,
        approvalRequestId: reqRecord.id,
        level: lvl.level,
        label: lvl.label,
        requiredRole: lvl.approverRole,
        status: "PENDING",
        dueAt: lvl.escalateAfterHours
          ? new Date(Date.now() + lvl.escalateAfterHours * 3600_000)
          : null,
      }));

      const createdSteps = await tx.insert(approvalSteps).values(stepsToInsert).returning();
      return { request: reqRecord, steps: createdSteps };
    });

    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.requesterUserId,
      action: "APPROVAL_REQUEST_CREATED",
      entity: "approval_requests",
      entityId: result.request.id,
      details: { entityType: params.entityType, totalLevels: result.request.totalLevels },
    });

    return result;
  }

  /**
   * Executes approve, reject, delegate, or cancel on the active step of an approval request.
   * Strictly enforces Maker-Checker separation (requester cannot approve their own request).
   */
  static async actOnRequest(params: {
    organizationId: string;
    requestId: string;
    actorUserId: string;
    actorRole: string;
    action: "approve" | "reject" | "delegate" | "cancel";
    comment?: string;
    delegateToUserId?: string;
  }) {
    const outcome = await db.transaction(async (tx) => {
      const [reqRecord] = await tx
        .select()
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.id, params.requestId),
            eq(approvalRequests.organizationId, params.organizationId)
          )
        )
        .limit(1);

      if (!reqRecord) throw new NotFoundError("Approval request not found");
      if (reqRecord.status !== "PENDING") {
        throw new AppError(`Cannot act on a ${reqRecord.status} request`, 400, "INVALID_APPROVAL_STATE");
      }

      if (params.action === "cancel") {
        if (reqRecord.requesterUserId !== params.actorUserId && params.actorRole !== "admin" && params.actorRole !== "super_admin") {
          throw new AuthorizationError("Only the requester or an administrator may cancel this request");
        }
        const [cancelled] = await tx
          .update(approvalRequests)
          .set({ status: "CANCELLED", resolvedAt: new Date(), updatedAt: new Date(), version: reqRecord.version + 1 })
          .where(and(eq(approvalRequests.id, reqRecord.id), eq(approvalRequests.version, reqRecord.version)))
          .returning();
        if (!cancelled) throw new ConflictError("Approval request was modified concurrently");
        return { request: cancelled, finalStatus: "CANCELLED" as const };
      }

      // Maker-checker policy: requester cannot approve or reject their own request
      if (reqRecord.requesterUserId && reqRecord.requesterUserId === params.actorUserId) {
        throw new AuthorizationError(
          "Maker-checker policy violation: you cannot approve or reject your own request."
        );
      }

      const [activeStep] = await tx
        .select()
        .from(approvalSteps)
        .where(
          and(
            eq(approvalSteps.approvalRequestId, reqRecord.id),
            eq(approvalSteps.level, reqRecord.currentLevel),
            eq(approvalSteps.status, "PENDING")
          )
        )
        .limit(1);

      if (!activeStep) {
        throw new AppError("Active approval step not found", 404, "STEP_NOT_FOUND");
      }

      // Verify actor is authorized for this step (assigned role, admin/super_admin override, or delegated user)
      const isAuthorized =
        activeStep.delegatedToUserId === params.actorUserId ||
        activeStep.requiredRole === params.actorRole ||
        params.actorRole === "super_admin" ||
        (activeStep.requiredRole === "manager" && params.actorRole === "admin");

      if (!isAuthorized) {
        throw new AuthorizationError(
          `Level ${activeStep.level} (${activeStep.label}) requires role ${activeStep.requiredRole}`
        );
      }

      if (params.action === "delegate") {
        if (!params.delegateToUserId) {
          throw new AppError("delegateToUserId is required", 400, "MISSING_DELEGATE");
        }
        if (params.delegateToUserId === reqRecord.requesterUserId) {
          throw new AuthorizationError("Cannot delegate approval back to the requester");
        }
        await tx
          .update(approvalSteps)
          .set({ delegatedToUserId: params.delegateToUserId, comment: params.comment ?? null })
          .where(eq(approvalSteps.id, activeStep.id));
        return { request: reqRecord, finalStatus: "PENDING" as const };
      }

      if (params.action === "reject") {
        if (!params.comment || !params.comment.trim()) {
          throw new AppError("Rejection reason is required", 400, "REASON_REQUIRED");
        }
        await tx
          .update(approvalSteps)
          .set({
            status: "REJECTED",
            decidedByUserId: params.actorUserId,
            comment: params.comment.trim(),
            decidedAt: new Date(),
          })
          .where(eq(approvalSteps.id, activeStep.id));

        const [rejected] = await tx
          .update(approvalRequests)
          .set({
            status: "REJECTED",
            resolvedAt: new Date(),
            updatedAt: new Date(),
            version: reqRecord.version + 1,
          })
          .where(and(eq(approvalRequests.id, reqRecord.id), eq(approvalRequests.version, reqRecord.version)))
          .returning();
        if (!rejected) throw new ConflictError("Approval request was modified concurrently");
        return { request: rejected, finalStatus: "REJECTED" as const };
      }

      // Approve active step
      await tx
        .update(approvalSteps)
        .set({
          status: "APPROVED",
          decidedByUserId: params.actorUserId,
          comment: params.comment?.trim() ?? null,
          decidedAt: new Date(),
        })
        .where(eq(approvalSteps.id, activeStep.id));

      const isFinalLevel = reqRecord.currentLevel >= reqRecord.totalLevels;
      const [updatedReq] = await tx
        .update(approvalRequests)
        .set({
          currentLevel: isFinalLevel ? reqRecord.currentLevel : reqRecord.currentLevel + 1,
          status: isFinalLevel ? "APPROVED" : "PENDING",
          resolvedAt: isFinalLevel ? new Date() : null,
          updatedAt: new Date(),
          version: reqRecord.version + 1,
        })
        .where(and(eq(approvalRequests.id, reqRecord.id), eq(approvalRequests.version, reqRecord.version)))
        .returning();

      if (!updatedReq) throw new ConflictError("Approval request was modified concurrently");
      return { request: updatedReq, finalStatus: (isFinalLevel ? "APPROVED" : "PENDING") as "APPROVED" | "PENDING" };
    });

    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.actorUserId,
      action: `APPROVAL_REQUEST_${params.action.toUpperCase()}`,
      entity: "approval_requests",
      entityId: params.requestId,
      details: {
        action: params.action,
        resultingStatus: outcome.finalStatus,
        currentLevel: outcome.request.currentLevel,
        comment: params.comment ?? null,
      },
    });

    if (outcome.request.requesterUserId) {
      await NotificationService.notifyUser({
        organizationId: params.organizationId,
        userId: outcome.request.requesterUserId,
        title: `Approval Request ${outcome.finalStatus}`,
        body: `"${outcome.request.title}" is now ${outcome.finalStatus}${params.comment ? ` — ${params.comment}` : ""}.`,
        category: "APPROVAL",
        entityType: "approval_requests",
        entityId: outcome.request.id,
        sendEmail: outcome.finalStatus === "APPROVED" || outcome.finalStatus === "REJECTED",
      });
    }

    return outcome;
  }
}
