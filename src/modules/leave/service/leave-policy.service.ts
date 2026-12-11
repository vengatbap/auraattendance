import { LeaveTypeRepository } from "../repository/leave-type.repository";
import { NewLeaveType } from "../types";
import { AuditService } from "@/modules/audit/service/audit.service";

export class LeavePolicyService {
  static async createType(data: NewLeaveType) {
    const type = await LeaveTypeRepository.create(data);
    await AuditService.log({
      organizationId: data.organizationId,
      userId: data.createdBy ?? null,
      action: "LEAVE_TYPE_CREATED",
      entity: "leave_types",
      entityId: type.id,
      details: { code: data.code, name: data.name },
    });
    return type;
  }

  static async updateType(
    id: string,
    organizationId: string,
    data: Partial<NewLeaveType>,
    userId?: string
  ) {
    const updated = await LeaveTypeRepository.update(id, organizationId, data);
    if (updated) {
      await AuditService.log({
        organizationId,
        userId: userId ?? data.updatedBy ?? null,
        action: "LEAVE_TYPE_UPDATED",
        entity: "leave_types",
        entityId: updated.id,
        details: { updatedFields: Object.keys(data) },
      });
    }
    return updated;
  }

  static async listTypes(organizationId: string) {
    return LeaveTypeRepository.list(organizationId);
  }

  static async getType(id: string, organizationId: string) {
    return LeaveTypeRepository.findById(id, organizationId);
  }
}
