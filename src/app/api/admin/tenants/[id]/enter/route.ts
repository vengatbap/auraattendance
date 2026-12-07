import { NextResponse } from "next/server";
import { enterSupportSession, getSession } from "@/lib/auth";
import { AuditService } from "@/modules/audit/service/audit.service";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";

const uuidSchema = z.string().uuid();

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session || !session.isPlatformUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid tenant identifier" }, { status: 400 });
    }

    const [tenant] = await db
      .select({ id: organizations.id, name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, id))
      .limit(1);

    if (!tenant) {
      return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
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

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error("Enter support mode error:", error);
    return NextResponse.json({ error: "Failed to enter support mode" }, { status: 500 });
  }
}
