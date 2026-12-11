import { db, type DbClient } from "@/db";
import { leaveRequests, employees, leaveTypes } from "@/db/schema";
import { eq, and, desc, gte, lte, inArray, isNull, type SQL } from "drizzle-orm";
import { LeaveRequest, NewLeaveRequest } from "../types";

export class LeaveRequestRepository {
  static async create(data: NewLeaveRequest, dbClient: DbClient = db): Promise<LeaveRequest> {
    const [result] = await dbClient.insert(leaveRequests).values(data).returning();
    return result;
  }

  static async findById(
    id: string,
    organizationId: string,
    dbClient: DbClient = db
  ): Promise<LeaveRequest | null> {
    const [result] = await dbClient
      .select()
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.id, id),
          eq(leaveRequests.organizationId, organizationId),
          isNull(leaveRequests.deletedAt)
        )
      )
      .limit(1);
    return result || null;
  }

  static async updateStatus(
    dbClient: DbClient,
    id: string,
    organizationId: string,
    expectedVersion: number,
    updates: Partial<NewLeaveRequest>
  ): Promise<LeaveRequest | null> {
    const [result] = await dbClient
      .update(leaveRequests)
      .set({
        ...updates,
        version: expectedVersion + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(leaveRequests.id, id),
          eq(leaveRequests.organizationId, organizationId),
          eq(leaveRequests.version, expectedVersion),
          isNull(leaveRequests.deletedAt)
        )
      )
      .returning();
    return result || null;
  }

  static async list(
    organizationId: string,
    filters?: { employeeId?: string; status?: string; startDate?: string; endDate?: string }
  ) {
    const conditions: SQL[] = [
      eq(leaveRequests.organizationId, organizationId),
      isNull(leaveRequests.deletedAt),
      eq(employees.organizationId, organizationId),
    ];

    if (filters?.employeeId) {
      conditions.push(eq(leaveRequests.employeeId, filters.employeeId));
    }
    if (filters?.status) {
      conditions.push(eq(leaveRequests.status, filters.status));
    }
    if (filters?.startDate) {
      conditions.push(gte(leaveRequests.startDate, filters.startDate));
    }
    if (filters?.endDate) {
      conditions.push(lte(leaveRequests.endDate, filters.endDate));
    }

    return db
      .select({
        request: leaveRequests,
        employee: employees,
        type: leaveTypes,
      })
      .from(leaveRequests)
      .innerJoin(employees, eq(leaveRequests.employeeId, employees.id))
      .innerJoin(leaveTypes, eq(leaveRequests.leaveTypeId, leaveTypes.id))
      .where(and(...conditions))
      .orderBy(desc(leaveRequests.createdAt));
  }

  static async findOverlappingApproved(
    organizationId: string,
    employeeId: string,
    startDate: string,
    endDate: string,
    dbClient: DbClient = db
  ) {
    return dbClient
      .select()
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.organizationId, organizationId),
          eq(leaveRequests.employeeId, employeeId),
          isNull(leaveRequests.deletedAt),
          inArray(leaveRequests.status, ["APPROVED", "PENDING"]),
          lte(leaveRequests.startDate, endDate),
          gte(leaveRequests.endDate, startDate)
        )
      );
  }

  static async findApprovedInRange(
    organizationId: string,
    employeeIds: string[],
    startStr: string,
    endStr: string
  ) {
    if (employeeIds.length === 0) return [];
    return db
      .select({
        request: leaveRequests,
        type: leaveTypes,
      })
      .from(leaveRequests)
      .innerJoin(leaveTypes, eq(leaveRequests.leaveTypeId, leaveTypes.id))
      .where(
        and(
          eq(leaveRequests.organizationId, organizationId),
          inArray(leaveRequests.employeeId, employeeIds),
          eq(leaveRequests.status, "APPROVED"),
          isNull(leaveRequests.deletedAt),
          lte(leaveRequests.startDate, endStr),
          gte(leaveRequests.endDate, startStr)
        )
      );
  }

  static async findApprovedForDate(organizationId: string, employeeId: string, dateStr: string) {
    const [request] = await db
      .select({
        leaveType: leaveTypes.name,
        isPaid: leaveTypes.isPaid,
        days: leaveRequests.requestedDays,
        requestId: leaveRequests.id,
        status: leaveRequests.status,
      })
      .from(leaveRequests)
      .innerJoin(leaveTypes, eq(leaveRequests.leaveTypeId, leaveTypes.id))
      .where(
        and(
          eq(leaveRequests.organizationId, organizationId),
          eq(leaveRequests.employeeId, employeeId),
          eq(leaveRequests.status, "APPROVED"),
          isNull(leaveRequests.deletedAt),
          lte(leaveRequests.startDate, dateStr),
          gte(leaveRequests.endDate, dateStr)
        )
      )
      .limit(1);

    return request || null;
  }
}
