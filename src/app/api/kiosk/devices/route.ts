import { randomBytes } from "crypto";
import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, invalidUuidResponse, isValidUuid, parseJsonBody } from "@/lib/api-helpers";
import { hashToken } from "@/lib/crypto";
import { kioskRepository } from "@/modules/attendance-engine/repository/kiosk.repository";
import { siteRepository } from "@/modules/sites/repository/site.repository";
import { AuditService } from "@/modules/audit/service/audit.service";

const createDeviceSchema = z.object({
  name: z.string().min(2).max(255),
  deviceCode: z.string().min(2).max(100).regex(/^[a-zA-Z0-9_-]+$/),
  siteId: z.string().uuid().optional().nullable(),
});

export async function GET() {
  try {
    const session = await getSession();
    const orgId = getTenantId(session);
    if (!session || !orgId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "settings.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const devices = await kioskRepository.listDevices(orgId);
    return createApiResponse({
      success: true,
      message: "Kiosk devices retrieved successfully",
      data: devices,
    });
  } catch (error) {
    return handleApiError(error, "Failed to list kiosk devices", "GET /api/kiosk/devices");
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    const orgId = getTenantId(session);
    if (!session || !orgId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "settings.update")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const parsed = createDeviceSchema.parse(bodyResult.data);

    if (parsed.siteId) {
      const site = await siteRepository.findById(parsed.siteId, orgId);
      if (!site) {
        return createApiResponse({
          success: false,
          message: "Site does not belong to this organization",
          status: 404,
        });
      }
    }

    const rawDeviceKey = `aura_kiosk_${randomBytes(24).toString("hex")}`;
    const device = await kioskRepository.createDevice({
      organizationId: orgId,
      siteId: parsed.siteId ?? null,
      name: parsed.name,
      deviceCode: parsed.deviceCode,
      tokenHash: hashToken(rawDeviceKey),
      createdBy: session.userId,
    });

    await AuditService.log({
      organizationId: orgId,
      userId: session.userId,
      action: "KIOSK_DEVICE_PROVISIONED",
      entity: "kiosk_devices",
      entityId: device.id,
      details: { deviceCode: device.deviceCode, siteId: device.siteId },
    });

    return createApiResponse({
      success: true,
      message: "Kiosk device provisioned successfully. Copy the device key now; it will not be shown again.",
      data: { device, deviceKey: rawDeviceKey },
      status: 201,
    });
  } catch (error) {
    return handleApiError(error, "Failed to provision kiosk device", "POST /api/kiosk/devices");
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await getSession();
    const orgId = getTenantId(session);
    if (!session || !orgId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "settings.update")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const id = req.nextUrl.searchParams.get("id");
    if (!id || !isValidUuid(id)) {
      return invalidUuidResponse("kiosk device id");
    }

    const revoked = await kioskRepository.revokeDevice(id, orgId);
    if (!revoked) {
      return createApiResponse({ success: false, message: "Kiosk device not found", status: 404 });
    }

    await AuditService.log({
      organizationId: orgId,
      userId: session.userId,
      action: "KIOSK_DEVICE_REVOKED",
      entity: "kiosk_devices",
      entityId: id,
    });

    return createApiResponse({
      success: true,
      message: "Kiosk device revoked successfully",
    });
  } catch (error) {
    return handleApiError(error, "Failed to revoke kiosk device", "DELETE /api/kiosk/devices");
  }
}
