import { AuditService } from "@/modules/audit/service/audit.service";
import { SalaryRepository } from "../repository/salary.repository";
import { employeeRepository } from "@/modules/employees/repository/employee.repository";
import { Allowance, Deduction } from "../types";
import { AppError } from "@/lib/errors";

export class SalaryService {
  /**
   * Configure a salary profile for a verified tenant-owned employee.
   * Preserves historical revisions via effective-dated superseding in a DB transaction.
   */
  static async configureSalary(
    organizationId: string,
    employeeId: string,
    userId: string,
    data: {
      currency: string;
      payFrequency: string;
      basicSalary: string;
      overtimeRate: string;
      workingDaysPerPeriod: string;
      workingHoursPerDay: string;
      fixedAllowances: Allowance[];
      fixedDeductions: Deduction[];
      effectiveFrom: string;
      effectiveTo?: string | null;
    }
  ) {
    // Cross-tenant protection: ensure employee belongs to organizationId
    const employee = await employeeRepository.findById(employeeId, organizationId);
    if (!employee) {
      throw new AppError("Employee not found in this organization", 404, "EMPLOYEE_NOT_FOUND");
    }

    const result = await SalaryRepository.upsertSalary(organizationId, employeeId, {
      ...data,
      currency: data.currency.toUpperCase(),
      updatedBy: userId,
    });

    await AuditService.log({
      organizationId,
      userId,
      action: "SALARY_CONFIGURED",
      entity: "salary_settings",
      entityId: result[0].id,
      details: {
        employeeId,
        currency: data.currency.toUpperCase(),
        basicSalary: data.basicSalary,
        overtimeRate: data.overtimeRate,
        payFrequency: data.payFrequency,
        effectiveFrom: data.effectiveFrom,
        effectiveTo: data.effectiveTo ?? null,
        allowanceCount: data.fixedAllowances.length,
        deductionCount: data.fixedDeductions.length,
      },
    });

    return result[0];
  }

  static async getSalary(organizationId: string, employeeId: string) {
    const salary = await SalaryRepository.getByEmployeeId(organizationId, employeeId);
    if (!salary) {
      throw new AppError("Salary configuration not found for employee", 404, "SALARY_NOT_CONFIGURED");
    }
    return salary;
  }

  static async listSalaries(organizationId: string) {
    return await SalaryRepository.listActiveByOrganization(organizationId);
  }
}
