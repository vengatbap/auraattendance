import { db } from "@/db";
import {
  attendanceLogs,
  employees,
  sites,
  leaveRequests,
  leaveTypes,
  payrollItems,
  payrollRuns,
  payrollPeriods,
  payslips,
} from "@/db/schema";
import { eq, and, gte, lte, isNull, inArray, type SQL } from "drizzle-orm";

const MAX_EXPORT_ROWS = 10_000;
const FINALIZED_PAYROLL_STATUSES = ["APPROVED", "PAID", "LOCKED"];

export class ReportRepository {
  static async getAttendanceExportRows(
    organizationId: string,
    startDate: string,
    endDate: string,
    filters?: { siteId?: string | null; employeeId?: string | null }
  ) {
    const conditions: SQL[] = [
      eq(attendanceLogs.organizationId, organizationId),
      eq(employees.organizationId, organizationId),
      isNull(attendanceLogs.deletedAt),
      gte(attendanceLogs.date, startDate),
      lte(attendanceLogs.date, endDate),
    ];
    if (filters?.siteId) conditions.push(eq(attendanceLogs.siteId, filters.siteId));
    if (filters?.employeeId) conditions.push(eq(attendanceLogs.employeeId, filters.employeeId));

    return db
      .select({
        employeeName: employees.name,
        employeeCode: employees.employeeCode,
        date: attendanceLogs.date,
        status: attendanceLogs.status,
        checkInTime: attendanceLogs.checkInTime,
        checkOutTime: attendanceLogs.checkOutTime,
        siteName: sites.name,
      })
      .from(attendanceLogs)
      .innerJoin(employees, eq(employees.id, attendanceLogs.employeeId))
      .leftJoin(sites, eq(sites.id, attendanceLogs.siteId))
      .where(and(...conditions))
      .limit(MAX_EXPORT_ROWS);
  }

  static async getLeaveExportRows(
    organizationId: string,
    startDate: string,
    endDate: string,
    filters?: { employeeId?: string | null }
  ) {
    const conditions: SQL[] = [
      eq(leaveRequests.organizationId, organizationId),
      eq(employees.organizationId, organizationId),
      isNull(leaveRequests.deletedAt),
      lte(leaveRequests.startDate, endDate),
      gte(leaveRequests.endDate, startDate),
    ];
    if (filters?.employeeId) conditions.push(eq(leaveRequests.employeeId, filters.employeeId));

    return db
      .select({
        employeeName: employees.name,
        employeeCode: employees.employeeCode,
        leaveType: leaveTypes.name,
        startDate: leaveRequests.startDate,
        endDate: leaveRequests.endDate,
        requestedDays: leaveRequests.requestedDays,
        status: leaveRequests.status,
      })
      .from(leaveRequests)
      .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
      .where(and(...conditions))
      .limit(MAX_EXPORT_ROWS);
  }

  static async getPayrollDetailExportRows(
    organizationId: string,
    startDate: string,
    endDate: string,
    filters?: { employeeId?: string | null }
  ) {
    const conditions: SQL[] = [
      eq(payrollItems.organizationId, organizationId),
      eq(payrollRuns.organizationId, organizationId),
      eq(employees.organizationId, organizationId),
      inArray(payrollRuns.status, FINALIZED_PAYROLL_STATUSES),
      isNull(payrollItems.deletedAt),
      lte(payrollPeriods.periodStart, endDate),
      gte(payrollPeriods.periodEnd, startDate),
    ];
    if (filters?.employeeId) conditions.push(eq(payrollItems.employeeId, filters.employeeId));

    return db
      .select({
        employeeName: employees.name,
        employeeCode: employees.employeeCode,
        periodName: payrollPeriods.name,
        runStatus: payrollRuns.status,
        basicSalary: payrollItems.basicSalary,
        presentDays: payrollItems.presentDays,
        absentDays: payrollItems.absentDays,
        overtimeAmount: payrollItems.overtimeAmount,
        allowanceAmount: payrollItems.allowanceAmount,
        deductionAmount: payrollItems.deductionAmount,
        unpaidAbsenceAmount: payrollItems.unpaidAbsenceAmount,
        grossPay: payrollItems.grossPay,
        netPay: payrollItems.netPay,
        calculationSnapshot: payrollItems.calculationSnapshot,
      })
      .from(payrollItems)
      .innerJoin(payrollRuns, eq(payrollRuns.id, payrollItems.payrollRunId))
      .innerJoin(payrollPeriods, eq(payrollPeriods.id, payrollRuns.payrollPeriodId))
      .innerJoin(employees, eq(employees.id, payrollItems.employeeId))
      .where(and(...conditions))
      .limit(MAX_EXPORT_ROWS);
  }

  static async getPayrollSummaryExportRows(
    organizationId: string,
    startDate: string,
    endDate: string
  ) {
    return db
      .select({
        department: employees.department,
        periodId: payrollPeriods.id,
        periodName: payrollPeriods.name,
        grossPay: payrollItems.grossPay,
        netPay: payrollItems.netPay,
        deductionAmount: payrollItems.deductionAmount,
        unpaidAbsenceAmount: payrollItems.unpaidAbsenceAmount,
        calculationSnapshot: payrollItems.calculationSnapshot,
      })
      .from(payrollItems)
      .innerJoin(payrollRuns, eq(payrollRuns.id, payrollItems.payrollRunId))
      .innerJoin(payrollPeriods, eq(payrollPeriods.id, payrollRuns.payrollPeriodId))
      .innerJoin(employees, eq(employees.id, payrollItems.employeeId))
      .where(
        and(
          eq(payrollItems.organizationId, organizationId),
          eq(payrollRuns.organizationId, organizationId),
          eq(employees.organizationId, organizationId),
          inArray(payrollRuns.status, FINALIZED_PAYROLL_STATUSES),
          isNull(payrollItems.deletedAt),
          lte(payrollPeriods.periodStart, endDate),
          gte(payrollPeriods.periodEnd, startDate)
        )
      )
      .limit(MAX_EXPORT_ROWS);
  }

  static async getPayslipExportRows(
    organizationId: string,
    startDate: string,
    endDate: string,
    filters?: { employeeId?: string | null }
  ) {
    const conditions: SQL[] = [
      eq(payslips.organizationId, organizationId),
      eq(employees.organizationId, organizationId),
      isNull(payslips.deletedAt),
      lte(payslips.periodStart, endDate),
      gte(payslips.periodEnd, startDate),
    ];
    if (filters?.employeeId) conditions.push(eq(payslips.employeeId, filters.employeeId));

    return db
      .select({
        payslipNumber: payslips.payslipNumber,
        employeeName: employees.name,
        employeeCode: employees.employeeCode,
        currency: payslips.currency,
        periodStart: payslips.periodStart,
        periodEnd: payslips.periodEnd,
        grossPay: payslips.grossPay,
        totalDeductions: payslips.totalDeductions,
        netPay: payslips.netPay,
        issuedAt: payslips.issuedAt,
      })
      .from(payslips)
      .innerJoin(employees, eq(employees.id, payslips.employeeId))
      .where(and(...conditions))
      .limit(MAX_EXPORT_ROWS);
  }

  static async getDailyAttendanceReport(
    organizationId: string,
    date: string,
    siteId?: string | null
  ) {
    const conditions: SQL[] = [
      eq(attendanceLogs.organizationId, organizationId),
      eq(employees.organizationId, organizationId),
      isNull(attendanceLogs.deletedAt),
      eq(attendanceLogs.date, date),
    ];
    if (siteId) conditions.push(eq(attendanceLogs.siteId, siteId));

    return db
      .select({
        employeeName: employees.name,
        employeeId: employees.employeeCode,
        status: attendanceLogs.status,
        checkInTime: attendanceLogs.checkInTime,
        checkOutTime: attendanceLogs.checkOutTime,
        siteName: sites.name,
      })
      .from(attendanceLogs)
      .innerJoin(employees, eq(employees.id, attendanceLogs.employeeId))
      .leftJoin(sites, eq(sites.id, attendanceLogs.siteId))
      .where(and(...conditions))
      .limit(MAX_EXPORT_ROWS);
  }

  static async getMonthlyAttendanceReport(
    organizationId: string,
    startDate: string,
    endDate: string,
    siteId?: string | null
  ) {
    const conditions: SQL[] = [
      eq(attendanceLogs.organizationId, organizationId),
      eq(employees.organizationId, organizationId),
      isNull(attendanceLogs.deletedAt),
      gte(attendanceLogs.date, startDate),
      lte(attendanceLogs.date, endDate),
    ];
    if (siteId) conditions.push(eq(attendanceLogs.siteId, siteId));

    return db
      .select({
        employeeUuid: employees.id,
        employeeName: employees.name,
        employeeId: employees.employeeCode,
        status: attendanceLogs.status,
        checkInTime: attendanceLogs.checkInTime,
        checkOutTime: attendanceLogs.checkOutTime,
      })
      .from(attendanceLogs)
      .innerJoin(employees, eq(employees.id, attendanceLogs.employeeId))
      .where(and(...conditions))
      .limit(MAX_EXPORT_ROWS);
  }

  static async getSiteAttendanceReport(organizationId: string, date: string) {
    return db
      .select({
        siteName: sites.name,
        siteId: sites.id,
        status: attendanceLogs.status,
        employeeName: employees.name,
        employeeId: employees.employeeCode,
        checkInTime: attendanceLogs.checkInTime,
        checkOutTime: attendanceLogs.checkOutTime,
      })
      .from(attendanceLogs)
      .innerJoin(employees, eq(employees.id, attendanceLogs.employeeId))
      .leftJoin(sites, eq(sites.id, attendanceLogs.siteId))
      .where(
        and(
          eq(attendanceLogs.organizationId, organizationId),
          eq(employees.organizationId, organizationId),
          isNull(attendanceLogs.deletedAt),
          eq(attendanceLogs.date, date)
        )
      )
      .limit(MAX_EXPORT_ROWS);
  }
}
