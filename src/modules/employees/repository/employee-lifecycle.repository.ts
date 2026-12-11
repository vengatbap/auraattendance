import { db } from "@/db";
import { employeeDocuments, employeeLifecycleEvents, employees } from "@/db/schema";
import { and, desc, eq, gte, isNull, lte } from "drizzle-orm";
import { NotFoundError } from "@/lib/errors";
import { AuditService } from "@/modules/audit/service/audit.service";

export type LifecycleEventType =
  | "JOINING"
  | "PROBATION_START"
  | "CONFIRMATION"
  | "PROMOTION"
  | "TRANSFER"
  | "SALARY_REVISION"
  | "RESIGNATION"
  | "TERMINATION"
  | "REJOINING";

export class EmployeeLifecycleRepository {
  static async findEmployeeByUserId(organizationId: string, userId: string) {
    const [emp] = await db
      .select()
      .from(employees)
      .where(
        and(
          eq(employees.organizationId, organizationId),
          eq(employees.userId, userId),
          isNull(employees.deletedAt)
        )
      )
      .limit(1);
    return emp ?? null;
  }

  static async listLifecycleEvents(organizationId: string, employeeId: string) {
    return db
      .select()
      .from(employeeLifecycleEvents)
      .where(
        and(
          eq(employeeLifecycleEvents.organizationId, organizationId),
          eq(employeeLifecycleEvents.employeeId, employeeId)
        )
      )
      .orderBy(desc(employeeLifecycleEvents.effectiveDate), desc(employeeLifecycleEvents.createdAt));
  }

  static async recordLifecycleEvent(params: {
    organizationId: string;
    employeeId: string;
    eventType: LifecycleEventType;
    effectiveDate: string;
    notes?: string;
    metadata?: Record<string, unknown>;
    performedBy: string;
  }) {
    const event = await db.transaction(async (tx) => {
      const [emp] = await tx
        .select()
        .from(employees)
        .where(
          and(
            eq(employees.id, params.employeeId),
            eq(employees.organizationId, params.organizationId),
            isNull(employees.deletedAt)
          )
        )
        .limit(1);
      if (!emp) throw new NotFoundError("Employee not found");

      const empUpdates: Partial<typeof employees.$inferInsert> = { updatedAt: new Date() };
      if (params.eventType === "JOINING") empUpdates.joiningDate = params.effectiveDate;
      if (params.eventType === "PROBATION_START" && typeof params.metadata?.probationEndDate === "string") {
        empUpdates.probationEndDate = params.metadata.probationEndDate;
      }
      if (params.eventType === "CONFIRMATION") empUpdates.confirmationDate = params.effectiveDate;
      if (params.eventType === "PROMOTION" && typeof params.metadata?.designation === "string") {
        empUpdates.designation = params.metadata.designation;
      }
      if (params.eventType === "TRANSFER" && typeof params.metadata?.siteId === "string") {
        empUpdates.siteId = params.metadata.siteId;
      }
      if (params.eventType === "RESIGNATION") {
        empUpdates.resignationDate = params.effectiveDate;
        empUpdates.status = "resigned";
        empUpdates.isActive = false;
      }
      if (params.eventType === "TERMINATION") {
        empUpdates.terminationDate = params.effectiveDate;
        empUpdates.status = "inactive";
        empUpdates.isActive = false;
      }
      if (params.eventType === "REJOINING") {
        empUpdates.status = "active";
        empUpdates.isActive = true;
        empUpdates.resignationDate = null;
        empUpdates.terminationDate = null;
      }

      await tx
        .update(employees)
        .set(empUpdates)
        .where(and(eq(employees.id, params.employeeId), eq(employees.organizationId, params.organizationId)));

      const [created] = await tx
        .insert(employeeLifecycleEvents)
        .values({
          organizationId: params.organizationId,
          employeeId: params.employeeId,
          eventType: params.eventType,
          effectiveDate: params.effectiveDate,
          notes: params.notes ?? null,
          metadata: params.metadata ?? {},
          performedBy: params.performedBy,
        })
        .returning();

      return created;
    });

    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.performedBy,
      action: `EMPLOYEE_LIFECYCLE_${params.eventType}`,
      entity: "employees",
      entityId: params.employeeId,
      details: { effectiveDate: params.effectiveDate, notes: params.notes, metadata: params.metadata },
    });

    return event;
  }

  static async listDocuments(organizationId: string, employeeId: string) {
    return db
      .select()
      .from(employeeDocuments)
      .where(
        and(
          eq(employeeDocuments.organizationId, organizationId),
          eq(employeeDocuments.employeeId, employeeId),
          isNull(employeeDocuments.deletedAt)
        )
      )
      .orderBy(desc(employeeDocuments.createdAt));
  }

  static async listExpiringDocuments(organizationId: string, withinDays = 30) {
    const today = new Date().toISOString().split("T")[0];
    const cutoff = new Date(Date.now() + withinDays * 86400_000).toISOString().split("T")[0];

    return db
      .select({
        document: employeeDocuments,
        employee: { id: employees.id, name: employees.name, employeeCode: employees.employeeCode },
      })
      .from(employeeDocuments)
      .innerJoin(employees, eq(employeeDocuments.employeeId, employees.id))
      .where(
        and(
          eq(employeeDocuments.organizationId, organizationId),
          isNull(employeeDocuments.deletedAt),
          gte(employeeDocuments.expiryDate, today),
          lte(employeeDocuments.expiryDate, cutoff)
        )
      )
      .orderBy(employeeDocuments.expiryDate);
  }

  static async createDocument(params: {
    organizationId: string;
    employeeId: string;
    documentType: string;
    documentNumber: string;
    title: string;
    issueDate?: string | null;
    expiryDate?: string | null;
    storageUrl?: string | null;
    uploadedBy: string;
  }) {
    const [emp] = await db
      .select({ id: employees.id })
      .from(employees)
      .where(
        and(
          eq(employees.id, params.employeeId),
          eq(employees.organizationId, params.organizationId),
          isNull(employees.deletedAt)
        )
      )
      .limit(1);
    if (!emp) throw new NotFoundError("Employee not found");

    const status =
      params.expiryDate && params.expiryDate < new Date().toISOString().split("T")[0]
        ? "EXPIRED"
        : "ACTIVE";

    const [created] = await db
      .insert(employeeDocuments)
      .values({
        organizationId: params.organizationId,
        employeeId: params.employeeId,
        documentType: params.documentType,
        documentNumber: params.documentNumber,
        title: params.title,
        issueDate: params.issueDate ?? null,
        expiryDate: params.expiryDate ?? null,
        storageUrl: params.storageUrl ?? null,
        status,
        uploadedBy: params.uploadedBy,
      })
      .returning();

    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.uploadedBy,
      action: "EMPLOYEE_DOCUMENT_CREATED",
      entity: "employee_documents",
      entityId: created.id,
      details: { employeeId: params.employeeId, documentType: params.documentType, expiryDate: params.expiryDate },
    });

    return created;
  }

  static async deleteDocument(organizationId: string, documentId: string, userId: string) {
    const [updated] = await db
      .update(employeeDocuments)
      .set({ deletedAt: new Date(), status: "ARCHIVED", updatedAt: new Date() })
      .where(
        and(
          eq(employeeDocuments.id, documentId),
          eq(employeeDocuments.organizationId, organizationId),
          isNull(employeeDocuments.deletedAt)
        )
      )
      .returning();
    if (!updated) throw new NotFoundError("Document not found");

    await AuditService.log({
      organizationId,
      userId,
      action: "EMPLOYEE_DOCUMENT_ARCHIVED",
      entity: "employee_documents",
      entityId: documentId,
      details: { employeeId: updated.employeeId, documentType: updated.documentType },
    });
  }
}
