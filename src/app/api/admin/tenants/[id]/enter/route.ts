import { enterSupportSession, getSession } from "@/lib/auth";
import { AuditService } from "@/modules/audit/service/audit.service";
import { organizationRepository } from "@/modules/platform/organizations/repository/organization.repository";
import { createApiResponse } from "@/lib/api-response";
import { isValidUuid, invalidUuidResponse, handleApiError } from "@/lib/api-helpers";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session || !session.isPlatformUser) {
      return createApiResponse({
        success: false,
        message: "Unauthorized",
        status: 403,
      });
    }

    const { id } = await params;
    if (!isValidUuid(id)) {
      return invalidUuidResponse("tenant id");
    }

    const tenant = await organizationRepository.findById(id);

    if (!tenant || tenant.deletedAt) {
      return createApiResponse({
        success: false,
        message: "Tenant not found",
        status: 404,
      });
    }

    await enterSupportSession(tenant.id);

    await AuditService.log({
      organizationId: tenant.id,
      userId: session.userId,
      action: "ENTER_SUPPORT_MODE",
      entity: "system",
      entityId: tenant.id,
      details: { message: "Platform admin entered support mode", tenantName: tenant.name },
    });

    return createApiResponse({
      success: true,
      message: "Entered support mode successfully",
      data: { tenantId: tenant.id, tenantName: tenant.name },
    });
  } catch (error: unknown) {
    return handleApiError(error, "Failed to enter support mode", "POST /api/admin/tenants/[id]/enter");
  }
}
