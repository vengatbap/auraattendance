import { LeaveBalanceRepository } from "../repository/leave-balance.repository";

export function computeAvailableLeaveDays(
  balance: {
    allocatedDays: number;
    carriedForwardDays?: number;
    usedDays: number;
    pendingDays: number;
  },
  leaveType: {
    carryForwardAllowed: boolean;
    maxCarryForward: number;
  }
): number {
  const effectiveCarryForward = leaveType.carryForwardAllowed
    ? Math.min(Math.max(0, balance.carriedForwardDays ?? 0), Math.max(0, leaveType.maxCarryForward))
    : 0;
  return balance.allocatedDays + effectiveCarryForward - balance.usedDays - balance.pendingDays;
}

export class LeaveBalanceService {
  static async getEmployeeBalances(organizationId: string, employeeId: string, year: number) {
    const balances = await LeaveBalanceRepository.listByEmployee(organizationId, employeeId, year);

    return balances.map((b) => ({
      ...b,
      available: computeAvailableLeaveDays(b.balance, b.type),
    }));
  }

  static async listAllOrganizationBalances(organizationId: string, year: number) {
    const balances = await LeaveBalanceRepository.listAll(organizationId, year);
    return balances.map((b) => ({
      ...b,
      available: computeAvailableLeaveDays(b.balance, b.type),
    }));
  }
}
