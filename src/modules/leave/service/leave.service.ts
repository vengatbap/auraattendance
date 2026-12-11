import { db } from "@/db";
import { LeaveRequestRepository } from "../repository/leave-request.repository";
import { LeaveBalanceRepository } from "../repository/leave-balance.repository";
import { LeaveTypeRepository } from "../repository/leave-type.repository";
import { computeAvailableLeaveDays } from "./leave-balance.service";
import { NewLeaveRequest, LeaveRequest, LeavePayrollSummary } from "../types";
import { AuditService } from "@/modules/audit/service/audit.service";
import { employeeRepository } from "@/modules/employees/repository/employee.repository";
import { AppError } from "@/lib/errors";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function calculateInclusiveCalendarDays(startDate: string, endDate: string): number {
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return 0;
  }
  return Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)) + 1;
}

function isSafeAttachmentUrl(url: string): boolean {
  return url.startsWith("https://") || url.startsWith("/");
}

export class LeaveService {
  /**
   * List leave requests strictly scoped to organizationId.
   */
  static async listRequests(
    organizationId: string,
    filters?: { employeeId?: string; status?: string; startDate?: string; endDate?: string }
  ) {
    return LeaveRequestRepository.list(organizationId, filters);
  }

  static async getRequest(id: string, organizationId: string) {
    return LeaveRequestRepository.findById(id, organizationId);
  }

  /**
   * Submit a new leave request inside an ACID transaction.
   * Enforces tenant ownership of employeeId & leaveTypeId, server-side day calculation,
   * attachment requirement, balance availability, and auditable ledger logging.
   */
  static async submitRequest(
    organizationId: string,
    employeeId: string,
    leaveTypeId: string,
    startDate: string,
    endDate: string,
    requestedDays: number,
    reason: string,
    attachmentUrl?: string,
    userId?: string
  ): Promise<LeaveRequest> {
    if (!ISO_DATE_RE.test(startDate) || !ISO_DATE_RE.test(endDate) || startDate > endDate) {
      throw new AppError("Invalid leave date range.", 400, "LEAVE_DATE_INVALID");
    }

    const calendarDays = calculateInclusiveCalendarDays(startDate, endDate);
    if (calendarDays <= 0) {
      throw new AppError("Invalid leave date range.", 400, "LEAVE_DATE_INVALID");
    }

    // Server-side day validation: allow exact calendar days, or half-day (0.5) on a single day
    const effectiveDays =
      calendarDays === 1 && requestedDays === 0.5 ? 0.5 : calendarDays;

    if (requestedDays <= 0 || Math.abs(requestedDays - effectiveDays) > 0.001) {
      throw new AppError(
        `Requested days (${requestedDays}) does not match the selected date range (${effectiveDays} day(s)).`,
        400,
        "LEAVE_DAYS_MISMATCH"
      );
    }

    if (attachmentUrl && !isSafeAttachmentUrl(attachmentUrl)) {
      throw new AppError("Attachment URL must use https:// or a relative path.", 400, "INVALID_ATTACHMENT_URL");
    }

    // Cross-tenant protection: verify employee belongs to caller's organization
    const employee = await employeeRepository.findById(employeeId, organizationId);
    if (!employee) {
      throw new AppError("Employee not found in this organization.", 404, "EMPLOYEE_NOT_FOUND");
    }

    // Get Leave Type (active, non-deleted, tenant-scoped)
    const leaveType = await LeaveTypeRepository.findById(leaveTypeId, organizationId);
    if (!leaveType || leaveType.status !== "ACTIVE") {
      throw new AppError("The specified leave type does not exist or is inactive.", 404, "LEAVE_TYPE_NOT_FOUND");
    }

    if (leaveType.requiresAttachment && !attachmentUrl) {
      throw new AppError("An attachment is required for this leave type.", 400, "LEAVE_ATTACHMENT_REQUIRED");
    }

    const currentYear = Number(startDate.slice(0, 4));
    const autoApprove = !leaveType.requiresApproval;

    const newRequest = await db.transaction(async (tx) => {
      const overlaps = await LeaveRequestRepository.findOverlappingApproved(
        organizationId,
        employeeId,
        startDate,
        endDate,
        tx
      );
      if (overlaps.length > 0) {
        throw new AppError(
          "There is an overlapping pending or approved leave request.",
          400,
          "LEAVE_OVERLAPPING_REQUEST"
        );
      }

      let balance = await LeaveBalanceRepository.findByEmployeeAndType(
        organizationId,
        employeeId,
        leaveTypeId,
        currentYear,
        tx
      );

      if (!balance) {
        balance = await LeaveBalanceRepository.create(
          {
            organizationId,
            employeeId,
            leaveTypeId,
            year: currentYear,
            allocatedDays: leaveType.annualAllowance,
            carriedForwardDays: 0,
            usedDays: 0,
            pendingDays: 0,
            createdBy: userId ?? null,
          },
          tx
        );

        await LeaveBalanceRepository.recordTransaction(tx, {
          organizationId,
          employeeId,
          leaveTypeId,
          year: currentYear,
          transactionType: "ALLOCATION",
          daysDelta: leaveType.annualAllowance,
          balanceSnapshot: {
            allocatedDays: balance.allocatedDays,
            carriedForwardDays: balance.carriedForwardDays,
            usedDays: balance.usedDays,
            pendingDays: balance.pendingDays,
          },
          reason: "Initial annual allowance auto-allocation",
          performedBy: userId ?? null,
        });
      }

      // Enforce balance check whenever leave type tracks a positive allowance or requires approval
      if (leaveType.isPaid || leaveType.annualAllowance > 0) {
        const available = computeAvailableLeaveDays(balance, leaveType);
        if (available < effectiveDays) {
          throw new AppError("Insufficient leave balance.", 400, "LEAVE_INSUFFICIENT_BALANCE");
        }
      }

      const balanceUpdates = autoApprove
        ? { usedDays: balance.usedDays + effectiveDays }
        : { pendingDays: balance.pendingDays + effectiveDays };

      const updatedBalance = await LeaveBalanceRepository.updateBalance(
        tx,
        balance.id,
        organizationId,
        balance.version,
        balanceUpdates
      );

      if (!updatedBalance) {
        throw new AppError("Leave balance was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
      }

      const now = new Date();
      const requestData: NewLeaveRequest = {
        organizationId,
        employeeId,
        leaveTypeId,
        startDate,
        endDate,
        requestedDays: effectiveDays,
        reason,
        attachmentUrl,
        status: autoApprove ? "APPROVED" : "PENDING",
        submittedAt: now,
        approvedAt: autoApprove ? now : null,
        approvedBy: autoApprove ? (userId ?? null) : null,
        createdBy: userId ?? null,
      };

      const created = await LeaveRequestRepository.create(requestData, tx);

      await LeaveBalanceRepository.recordTransaction(tx, {
        organizationId,
        employeeId,
        leaveTypeId,
        leaveRequestId: created.id,
        year: currentYear,
        transactionType: autoApprove ? "APPROVAL_DEBIT" : "PENDING_RESERVE",
        daysDelta: -effectiveDays,
        balanceSnapshot: {
          allocatedDays: updatedBalance.allocatedDays,
          carriedForwardDays: updatedBalance.carriedForwardDays,
          usedDays: updatedBalance.usedDays,
          pendingDays: updatedBalance.pendingDays,
        },
        reason,
        performedBy: userId ?? null,
      });

      return created;
    });

    await AuditService.log({
      organizationId,
      userId: userId ?? null,
      action: autoApprove ? "LEAVE_AUTO_APPROVED" : "LEAVE_SUBMITTED",
      entity: "leave_requests",
      entityId: newRequest.id,
      details: { requestedDays: effectiveDays, leaveTypeId, employeeId },
    });

    return newRequest;
  }

  /**
   * Approve a leave request atomically inside a DB transaction.
   * Enforces maker-checker separation (cannot self-approve a request you created).
   */
  static async approveRequest(
    organizationId: string,
    requestId: string,
    approverId: string
  ): Promise<LeaveRequest> {
    const updatedRequest = await db.transaction(async (tx) => {
      const request = await LeaveRequestRepository.findById(requestId, organizationId, tx);
      if (!request) throw new AppError("Leave request not found.", 404, "LEAVE_REQUEST_NOT_FOUND");
      if (request.status !== "PENDING") {
        throw new AppError("Only PENDING requests can be approved.", 400, "LEAVE_INVALID_STATE");
      }

      if (request.createdBy && request.createdBy === approverId) {
        throw new AppError(
          "Maker-checker policy violation: you cannot approve a leave request you submitted.",
          403,
          "SELF_APPROVAL_FORBIDDEN"
        );
      }

      const currentYear = Number(request.startDate.slice(0, 4));
      const balance = await LeaveBalanceRepository.findByEmployeeAndType(
        organizationId,
        request.employeeId,
        request.leaveTypeId,
        currentYear,
        tx
      );
      if (!balance) throw new AppError("Balance record not found.", 404, "LEAVE_BALANCE_NOT_FOUND");

      const updatedBalance = await LeaveBalanceRepository.updateBalance(
        tx,
        balance.id,
        organizationId,
        balance.version,
        {
          pendingDays: Math.max(0, balance.pendingDays - request.requestedDays),
          usedDays: balance.usedDays + request.requestedDays,
        }
      );

      if (!updatedBalance) {
        throw new AppError("Leave balance was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
      }

      const updated = await LeaveRequestRepository.updateStatus(
        tx,
        request.id,
        organizationId,
        request.version,
        {
          status: "APPROVED",
          approvedAt: new Date(),
          approvedBy: approverId,
          updatedBy: approverId,
        }
      );

      if (!updated) {
        throw new AppError("Leave request was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
      }

      await LeaveBalanceRepository.recordTransaction(tx, {
        organizationId,
        employeeId: request.employeeId,
        leaveTypeId: request.leaveTypeId,
        leaveRequestId: request.id,
        year: currentYear,
        transactionType: "APPROVAL_DEBIT",
        daysDelta: 0, // already reserved in pending; finalized to used
        balanceSnapshot: {
          allocatedDays: updatedBalance.allocatedDays,
          carriedForwardDays: updatedBalance.carriedForwardDays,
          usedDays: updatedBalance.usedDays,
          pendingDays: updatedBalance.pendingDays,
        },
        reason: "Leave request approved",
        performedBy: approverId,
      });

      return updated;
    });

    await AuditService.log({
      organizationId,
      userId: approverId,
      action: "LEAVE_APPROVED",
      entity: "leave_requests",
      entityId: updatedRequest.id,
      details: { requestedDays: updatedRequest.requestedDays, leaveTypeId: updatedRequest.leaveTypeId },
    });

    return updatedRequest;
  }

  /**
   * Reject a leave request atomically inside a DB transaction.
   */
  static async rejectRequest(
    organizationId: string,
    requestId: string,
    rejecterId: string,
    rejectionReason: string
  ): Promise<LeaveRequest> {
    const updatedRequest = await db.transaction(async (tx) => {
      const request = await LeaveRequestRepository.findById(requestId, organizationId, tx);
      if (!request) throw new AppError("Leave request not found.", 404, "LEAVE_REQUEST_NOT_FOUND");
      if (request.status !== "PENDING") {
        throw new AppError("Only PENDING requests can be rejected.", 400, "LEAVE_INVALID_STATE");
      }

      const currentYear = Number(request.startDate.slice(0, 4));
      const balance = await LeaveBalanceRepository.findByEmployeeAndType(
        organizationId,
        request.employeeId,
        request.leaveTypeId,
        currentYear,
        tx
      );
      if (!balance) throw new AppError("Balance record not found.", 404, "LEAVE_BALANCE_NOT_FOUND");

      const updatedBalance = await LeaveBalanceRepository.updateBalance(
        tx,
        balance.id,
        organizationId,
        balance.version,
        {
          pendingDays: Math.max(0, balance.pendingDays - request.requestedDays),
        }
      );

      if (!updatedBalance) {
        throw new AppError("Leave balance was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
      }

      const updated = await LeaveRequestRepository.updateStatus(
        tx,
        request.id,
        organizationId,
        request.version,
        {
          status: "REJECTED",
          rejectedAt: new Date(),
          rejectedBy: rejecterId,
          rejectionReason,
          updatedBy: rejecterId,
        }
      );

      if (!updated) {
        throw new AppError("Leave request was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
      }

      await LeaveBalanceRepository.recordTransaction(tx, {
        organizationId,
        employeeId: request.employeeId,
        leaveTypeId: request.leaveTypeId,
        leaveRequestId: request.id,
        year: currentYear,
        transactionType: "REJECTION_RELEASE",
        daysDelta: request.requestedDays,
        balanceSnapshot: {
          allocatedDays: updatedBalance.allocatedDays,
          carriedForwardDays: updatedBalance.carriedForwardDays,
          usedDays: updatedBalance.usedDays,
          pendingDays: updatedBalance.pendingDays,
        },
        reason: rejectionReason,
        performedBy: rejecterId,
      });

      return updated;
    });

    await AuditService.log({
      organizationId,
      userId: rejecterId,
      action: "LEAVE_REJECTED",
      entity: "leave_requests",
      entityId: updatedRequest.id,
      details: { rejectionReason },
    });

    return updatedRequest;
  }

  /**
   * Cancel a leave request atomically inside a DB transaction.
   */
  static async cancelRequest(
    organizationId: string,
    requestId: string,
    cancellerId: string
  ): Promise<LeaveRequest> {
    const { updatedRequest, previousStatus } = await db.transaction(async (tx) => {
      const request = await LeaveRequestRepository.findById(requestId, organizationId, tx);
      if (!request) throw new AppError("Leave request not found.", 404, "LEAVE_REQUEST_NOT_FOUND");
      if (request.status !== "PENDING" && request.status !== "APPROVED") {
        throw new AppError("Only PENDING or APPROVED requests can be cancelled.", 400, "LEAVE_INVALID_STATE");
      }

      const currentYear = Number(request.startDate.slice(0, 4));
      const balance = await LeaveBalanceRepository.findByEmployeeAndType(
        organizationId,
        request.employeeId,
        request.leaveTypeId,
        currentYear,
        tx
      );
      if (!balance) throw new AppError("Balance record not found.", 404, "LEAVE_BALANCE_NOT_FOUND");

      let newPendingDays = balance.pendingDays;
      let newUsedDays = balance.usedDays;

      if (request.status === "PENDING") {
        newPendingDays = Math.max(0, balance.pendingDays - request.requestedDays);
      } else if (request.status === "APPROVED") {
        newUsedDays = Math.max(0, balance.usedDays - request.requestedDays);
      }

      const updatedBalance = await LeaveBalanceRepository.updateBalance(
        tx,
        balance.id,
        organizationId,
        balance.version,
        {
          pendingDays: newPendingDays,
          usedDays: newUsedDays,
        }
      );

      if (!updatedBalance) {
        throw new AppError("Leave balance was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
      }

      const updated = await LeaveRequestRepository.updateStatus(
        tx,
        request.id,
        organizationId,
        request.version,
        {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancelledBy: cancellerId,
          updatedBy: cancellerId,
        }
      );

      if (!updated) {
        throw new AppError("Leave request was modified concurrently.", 409, "CONCURRENCY_CONFLICT");
      }

      await LeaveBalanceRepository.recordTransaction(tx, {
        organizationId,
        employeeId: request.employeeId,
        leaveTypeId: request.leaveTypeId,
        leaveRequestId: request.id,
        year: currentYear,
        transactionType: "CANCELLATION_REFUND",
        daysDelta: request.requestedDays,
        balanceSnapshot: {
          allocatedDays: updatedBalance.allocatedDays,
          carriedForwardDays: updatedBalance.carriedForwardDays,
          usedDays: updatedBalance.usedDays,
          pendingDays: updatedBalance.pendingDays,
        },
        reason: `Cancelled from ${request.status}`,
        performedBy: cancellerId,
      });

      return { updatedRequest: updated, previousStatus: request.status };
    });

    await AuditService.log({
      organizationId,
      userId: cancellerId,
      action: "LEAVE_CANCELLED",
      entity: "leave_requests",
      entityId: updatedRequest.id,
      details: { previousStatus },
    });

    return updatedRequest;
  }

  static async getPayrollSummary(
    organizationId: string,
    employeeId: string,
    periodStart: Date,
    periodEnd: Date
  ): Promise<LeavePayrollSummary> {
    const batch = await this.getBatchPayrollSummaries(organizationId, [employeeId], periodStart, periodEnd);
    return batch[employeeId];
  }

  static async getBatchPayrollSummaries(
    organizationId: string,
    employeeIds: string[],
    periodStart: Date,
    periodEnd: Date
  ): Promise<Record<string, LeavePayrollSummary>> {
    const startStr = periodStart.toISOString().split("T")[0];
    const endStr = periodEnd.toISOString().split("T")[0];

    const relevantRequests = await LeaveRequestRepository.findApprovedInRange(
      organizationId,
      employeeIds,
      startStr,
      endStr
    );

    const summaries: Record<string, LeavePayrollSummary> = {};
    for (const empId of employeeIds) {
      summaries[empId] = {
        employeeId: empId,
        periodStart,
        periodEnd,
        paidLeaveDays: 0,
        unpaidLeaveDays: 0,
        approvedLeaveDays: 0,
      };
    }

    for (const req of relevantRequests) {
      const empId = req.request.employeeId;
      const summary = summaries[empId];
      if (!summary) continue;

      const reqStart = new Date(`${req.request.startDate}T00:00:00Z`);
      const reqEnd = new Date(`${req.request.endDate}T00:00:00Z`);
      const pStart = new Date(`${startStr}T00:00:00Z`);
      const pEnd = new Date(`${endStr}T00:00:00Z`);

      const overlapStart = reqStart < pStart ? pStart : reqStart;
      const overlapEnd = reqEnd > pEnd ? pEnd : reqEnd;

      if (overlapStart <= overlapEnd) {
        const msPerDay = 1000 * 60 * 60 * 24;
        const calendarOverlapDays = Math.round((overlapEnd.getTime() - overlapStart.getTime()) / msPerDay) + 1;
        // Preserve half-day precision when the full request falls inside the period
        const days =
          reqStart >= pStart && reqEnd <= pEnd
            ? Math.min(req.request.requestedDays, calendarOverlapDays)
            : calendarOverlapDays;

        summary.approvedLeaveDays += days;
        if (req.type.isPaid) {
          summary.paidLeaveDays += days;
        } else {
          summary.unpaidLeaveDays += days;
        }
      }
    }

    return summaries;
  }

  static async getApprovedLeaveForEmployeeDate(
    organizationId: string,
    employeeId: string,
    dateStr: string
  ) {
    return LeaveRequestRepository.findApprovedForDate(organizationId, employeeId, dateStr);
  }
}
