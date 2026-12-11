import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { createApiResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/api-helpers";
import { organizationRepository } from "@/modules/platform/organizations/repository/organization.repository";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return createApiResponse({
        success: false,
        message: "Unauthorized",
        status: 401,
      });
    }

    if (PermissionService.cannot(session, "platform.users.read")) {
      return createApiResponse({
        success: false,
        message: "Forbidden: insufficient permissions",
        status: 403,
      });
    }

    const rawLimit = Number.parseInt(req.nextUrl.searchParams.get("limit") || "100", 10);
    const rawOffset = Number.parseInt(req.nextUrl.searchParams.get("offset") || "0", 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 100;
    const offset = Number.isFinite(rawOffset) ? Math.max(rawOffset, 0) : 0;

    const allUsers = await organizationRepository.listPlatformUsers(limit, offset);

    return createApiResponse({
      success: true,
      message: "Platform users retrieved successfully",
      data: allUsers,
    });
  } catch (error) {
    return handleApiError(error, "Failed to fetch platform users", "GET /api/admin/users");
  }
}
