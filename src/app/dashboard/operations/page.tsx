import { OperationsClient } from "./operations-client";
import { getSession } from "@/lib/auth";
import { PermissionService } from "@/lib/rbac";
import { redirect } from "next/navigation";

export const metadata = {
  title: "Operations Hub | Aura",
};

export default async function OperationsPage() {
  const session = await getSession();
  
  if (!session || PermissionService.cannot(session, "attendance.adjust")) {
    redirect("/dashboard");
  }

  return (
    <div className="flex-1 w-full min-h-[calc(100vh-4rem)] p-4 sm:p-8 pt-10">
      <OperationsClient />
    </div>
  );
}
