import { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, getTenantId } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError, invalidUuidResponse, isValidUuid, parseJsonBody } from "@/lib/api-helpers";
import { EmployeeLifecycleRepository } from "@/modules/employees/repository/employee-lifecycle.repository";

const DocumentSchema = z.object({
  documentType: z.enum([
    "CPR",
    "IQAMA",
    "EMIRATES_ID",
    "QID",
    "CIVIL_ID",
    "PASSPORT",
    "VISA",
    "AADHAAR",
    "PAN",
    "UAN",
    "CONTRACT",
    "OTHER",
  ]),
  documentNumber: z.string().trim().min(2).max(120),
  title: z.string().trim().min(2).max(255),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  storageUrl: z.string().url().optional().nullable(),
});

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "employee.read")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const { id } = await params;
    if (!isValidUuid(id)) return invalidUuidResponse("employee id");

    const docs = await EmployeeLifecycleRepository.listDocuments(tenantId, id);
    return createApiResponse({ success: true, message: "Documents fetched", data: docs });
  } catch (error) {
    return handleApiError(error, "Failed to fetch documents", "GET /api/employees/[id]/documents");
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "employee.update")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const { id } = await params;
    if (!isValidUuid(id)) return invalidUuidResponse("employee id");

    const bodyResult = await parseJsonBody(req);
    if (bodyResult.error) return bodyResult.error;
    const parsed = DocumentSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return createApiResponse({
        success: false,
        message: "Validation failed",
        errors: parsed.error.issues,
        status: 400,
      });
    }

    const doc = await EmployeeLifecycleRepository.createDocument({
      organizationId: tenantId,
      employeeId: id,
      uploadedBy: session.userId,
      ...parsed.data,
    });

    return createApiResponse({
      success: true,
      message: "Employee document saved",
      data: doc,
      status: 201,
    });
  } catch (error) {
    return handleApiError(error, "Failed to save document", "POST /api/employees/[id]/documents");
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const tenantId = getTenantId(session);
    if (!session || !tenantId) {
      return createApiResponse({ success: false, message: "Unauthorized", status: 401 });
    }
    if (PermissionService.cannot(session, "employee.update")) {
      return createApiResponse({ success: false, message: "Forbidden", status: 403 });
    }

    const { id } = await params;
    if (!isValidUuid(id)) return invalidUuidResponse("employee id");

    const documentId = req.nextUrl.searchParams.get("documentId") || "";
    if (!isValidUuid(documentId)) return invalidUuidResponse("documentId");

    await EmployeeLifecycleRepository.deleteDocument(tenantId, documentId, session.userId);
    return createApiResponse({ success: true, message: "Document archived" });
  } catch (error) {
    return handleApiError(error, "Failed to archive document", "DELETE /api/employees/[id]/documents");
  }
}
