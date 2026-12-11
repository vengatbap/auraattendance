import { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getSession, getTenantId } from "@/lib/auth";
import { authRepository } from "@/modules/auth/repository/auth.repository";
import { organizationRepository } from "@/modules/platform/organizations/repository/organization.repository";
import { AppShell } from "@/components/layout/app-shell";
import { OperationsService } from "@/modules/operations/service/operations.service";
import { PermissionService } from "@/lib/rbac";

const navItems = [
  { label: "Overview", href: "/dashboard", icon: "LayoutDashboard", permission: "attendance.read" as const },
  { label: "Self-Service", href: "/dashboard/ess", icon: "Users2", permission: "ess.read" as const },
  { label: "Attendance", href: "/dashboard/attendance", icon: "Clock", permission: "attendance.read" as const },
  { label: "Scheduling", href: "/dashboard/scheduling", icon: "Calendar", permission: "scheduling.read" as const },
  { label: "Employees", href: "/dashboard/employees", icon: "Users2", permission: "employee.read" as const },
  { label: "Departments", href: "/dashboard/departments", icon: "Building2", permission: "department.read" as const },
  { label: "Sites", href: "/dashboard/sites", icon: "MapPin", permission: "site.read" as const },
  { label: "Operations", href: "/dashboard/operations", icon: "AlertCircle", permission: "attendance.adjust" as const, hasBadge: true },
  { label: "Leave", href: "/dashboard/leave", icon: "Calendar", permission: "leave.read" as const },
  { label: "Approvals", href: "/dashboard/approvals", icon: "ShieldCheck", permission: "approvals.read" as const },
  { label: "Payroll", href: "/dashboard/payroll", icon: "CreditCard", permission: "payroll.read" as const },
  { label: "Compliance", href: "/dashboard/compliance", icon: "ShieldCheck", permission: "compliance.read" as const },
  { label: "Reports", href: "/dashboard/reports", icon: "FileText", permission: "report.read" as const },
  { label: "Admins", href: "/dashboard/admins", icon: "ShieldCheck", permission: "user.read" as const },
  { label: "Audit Logs", href: "/dashboard/audit-logs", icon: "Activity", permission: "user.read" as const },
  { label: "Settings", href: "/dashboard/settings", icon: "Settings", permission: "settings.read" as const },
];

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session || !session.userId) {
    redirect("/login");
  }

  const tenantId = getTenantId(session);
  if (!tenantId) {
    if (session.isPlatformUser) {
      redirect("/admin");
    }
    redirect("/login");
  }

  const [userRecord, orgRecord] = await Promise.all([
    authRepository.findUserById(session.userId),
    organizationRepository.findById(tenantId),
  ]);

  let operationsCount = 0;
  if (PermissionService.can(session, "attendance.adjust")) {
    try {
      const anomalies = await OperationsService.getAnomalies(tenantId);
      operationsCount = anomalies.length;
    } catch {
      // Non-fatal badge count failure
    }
  }

  const topbarUser = {
    name: userRecord?.name || "User",
    email: userRecord?.email || "",
    role: session.role,
    isPlatformUser: session.isPlatformUser,
    supportTenantId: session.supportTenantId || null,
  };

  const allowedNavigation = navItems.filter((item) => PermissionService.can(session, item.permission));

  return (
    <AppShell
      user={topbarUser}
      navigation={allowedNavigation}
      title={orgRecord?.name || "Workspace"}
      operationsCount={operationsCount}
    >
      <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto">{children}</div>
    </AppShell>
  );
}
