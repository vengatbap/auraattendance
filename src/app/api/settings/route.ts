import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { AuditService } from "@/modules/audit/service/audit.service";
import { createApiResponse } from "@/lib/api-response";
import { parseJsonBody, handleApiError } from "@/lib/api-helpers";
import { organizationRepository } from "@/modules/platform/organizations/repository/organization.repository";
import { encryptSecret } from "@/lib/crypto";

const MASKED_SECRET = "••••••••";

const settingsSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  companyName: z.string().max(255).optional().nullable(),
  logo: z.string().max(750_000).optional().nullable(),
  primaryColor: z.string().max(32).optional(),
  secondaryColor: z.string().max(32).optional(),
  timezone: z.string().min(1).max(100).optional(),
  dateFormat: z.string().max(32).optional(),
  language: z.enum(["en", "ar", "ta", "ml", "kn", "te"]).optional(),
  countryCode: z.enum(["BH", "SA", "AE", "QA", "KW", "OM", "IN", "US"]).optional(),
  regionState: z.enum(["TN", "KL", "KA", "AP", "TS"]).optional().nullable(),
  defaultCurrency: z.string().length(3).optional(),
  weekendDays: z.array(z.number().int().min(0).max(6)).optional(),
  ramadanModeEnabled: z.boolean().optional(),
  isOnboarded: z.boolean().optional(),
  supportEmail: z.string().email().or(z.literal("")).optional().nullable(),
  allowMultiplePunches: z.boolean().optional(),
  minimumPunchGapMinutes: z.number().int().min(0).max(720).optional(),
  autoCheckout: z.boolean().optional(),
  autoCheckoutTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  gracePeriodMinutes: z.number().int().min(0).max(240).optional(),
  lateAfterTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  faceMatchThreshold: z.number().min(0.25).max(0.75).optional(),
  attendanceFaceEnabled: z.boolean().optional(),
  attendancePinFallbackEnabled: z.boolean().optional(),
  smtpSettings: z
    .object({
      host: z.string().max(255).optional(),
      port: z.number().int().min(1).max(65535).optional(),
      user: z.string().max(255).optional(),
      pass: z.string().max(512).optional(),
      fromEmail: z.string().email().or(z.literal("")).optional(),
    })
    .optional()
    .nullable(),
  whatsappEnabled: z.boolean().optional(),
  smsEnabled: z.boolean().optional(),
});

function sanitizeOrgSettings<T extends { smtpSettings?: unknown }>(org: T): T {
  if (!org.smtpSettings || typeof org.smtpSettings !== "object") return org;
  const smtp = { ...(org.smtpSettings as Record<string, unknown>) };
  if (typeof smtp.pass === "string" && smtp.pass.length > 0) {
    smtp.pass = MASKED_SECRET;
  }
  return { ...org, smtpSettings: smtp };
}

export async function GET() {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({
        success: false,
        message: "Unauthorized",
        status: 401,
      });
    }

    if (PermissionService.cannot(session, "settings.read")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const org = await organizationRepository.findById(tenantId);

    if (!org) {
      return createApiResponse({
        success: false,
        message: "Organization not found",
        status: 404,
      });
    }

    return createApiResponse({
      success: true,
      message: "Settings fetched successfully",
      data: sanitizeOrgSettings(org),
    });
  } catch (error) {
    return handleApiError(error, "Failed to fetch settings", "GET /api/settings");
  }
}

export async function PUT(req: NextRequest) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({
        success: false,
        message: "Unauthorized",
        status: 401,
      });
    }

    if (PermissionService.cannot(session, "settings.update")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const result = settingsSchema.safeParse(bodyResult.data);
    if (!result.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: result.error.issues,
        status: 400,
      });
    }

    const originalOrg = await organizationRepository.findById(tenantId);

    if (!originalOrg) {
      return createApiResponse({
        success: false,
        message: "Organization not found",
        status: 404,
      });
    }

    const updatePayload = { ...result.data };
    if (updatePayload.smtpSettings) {
      const existingSmtp = (originalOrg.smtpSettings as Record<string, unknown> | null) ?? {};
      let nextPass: string | undefined;
      if (updatePayload.smtpSettings.pass === MASKED_SECRET) {
        nextPass = typeof existingSmtp.pass === "string" ? existingSmtp.pass : undefined;
      } else if (updatePayload.smtpSettings.pass && updatePayload.smtpSettings.pass.length > 0) {
        nextPass = JSON.stringify(encryptSecret(updatePayload.smtpSettings.pass, "smtp"));
      }
      updatePayload.smtpSettings = {
        ...updatePayload.smtpSettings,
        pass: nextPass,
      };
    }

    const updated = await organizationRepository.update(tenantId, updatePayload);

    await AuditService.log({
      organizationId: tenantId,
      userId: session.userId,
      action: "SETTINGS_UPDATED",
      entity: "organizations",
      entityId: tenantId,
      details: { updatedFields: Object.keys(result.data) },
    });

    return createApiResponse({
      success: true,
      message: "Settings saved successfully",
      data: sanitizeOrgSettings(updated),
    });
  } catch (error) {
    return handleApiError(error, "Failed to save settings", "PUT /api/settings");
  }
}
