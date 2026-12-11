import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, parseJsonBody } from "@/lib/api-helpers";
import { ComplianceService } from "@/modules/compliance/compliance.service";

const SimulateSchema = z.object({
  countryCode: z.enum(["BH", "SA", "AE", "QA", "KW", "OM", "IN"]),
  regionState: z.enum(["TN", "KL", "KA", "AP", "TS"]).optional().nullable(),
  nationality: z.enum(["citizen", "expat"]).default("expat"),
  basicSalary: z.string().regex(/^\d+(\.\d{1,4})?$/),
  grossSalary: z.string().regex(/^\d+(\.\d{1,4})?$/),
  yearsOfService: z.number().min(0).max(60).optional(),
  terminationReason: z.enum(["resignation", "termination", "end_of_contract"]).optional(),
});

export async function GET() {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "compliance.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    return createApiResponse({
      success: true,
      message: "Jurisdiction compliance rules retrieved",
      data: ComplianceService.listJurisdictions(),
    });
  } catch (error) {
    return handleApiError(error, "Failed to retrieve compliance rules", "GET /api/compliance");
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "compliance.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const parsed = SimulateSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: parsed.error.issues,
        status: 400,
      });
    }

    const result = ComplianceService.calculateStatutory(parsed.data);
    return createApiResponse({
      success: true,
      message: "Statutory calculation completed",
      data: result,
    });
  } catch (error) {
    return handleApiError(error, "Failed to run statutory calculation", "POST /api/compliance");
  }
}
