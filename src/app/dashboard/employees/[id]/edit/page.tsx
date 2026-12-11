"use client";

import { use, useEffect, useState } from "react";
import { EmployeeForm } from "@/components/dashboard/employee-form";
import { FaceRegistration } from "@/components/dashboard/face-registration";
import { EmployeePinCard } from "@/components/dashboard/employee-pin-card";
import { EmployeeLifecycleCard } from "@/components/dashboard/employee-lifecycle-card";
import { SkeletonTable } from "@/components/ui/skeletons";
import { toast } from "sonner";
import type { Employee as EmployeeType } from "@/types";

export default function EditEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [employee, setEmployee] = useState<EmployeeType | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    async function fetchEmployee() {
      try {
        const res = await fetch(`/api/employees/${id}`);
        const result = await res.json();
        if (!res.ok || !result.success || !result.data) {
          throw new Error(result.message || "Employee not found");
        }
        setEmployee(result.data);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to load employee details";
        setLoadError(msg);
        toast.error(msg);
      } finally {
        setLoading(false);
      }
    }
    void fetchEmployee();
  }, [id]);

  if (loading) {
    return (
      <div className="space-y-4">
        <SkeletonTable rows={5} />
      </div>
    );
  }

  if (loadError || !employee) {
    return (
      <div className="rounded-xl border border-red-500/20 bg-red-500/10 p-6 text-center text-sm text-red-300">
        {loadError || "Employee not found"}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-white">Edit Employee</h1>
        <p className="text-slate-400 mt-1 text-sm">
          Update employee profile, biometric enrollment, and kiosk fallback PIN.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <EmployeeForm
            initialData={{
              id: employee.id,
              employeeCode: employee.employeeCode,
              governmentId: employee.governmentId,
              name: employee.name,
              siteId: employee.siteId ?? undefined,
              departmentId: employee.departmentId ?? undefined,
              designation: employee.designation ?? undefined,
              phone: employee.phone ?? undefined,
              email: employee.email ?? undefined,
              status: employee.status,
            }}
            isEdit
          />

          <EmployeePinCard employeeId={employee.id} employeeCode={employee.employeeCode} />
        </div>

        <FaceRegistration
          employeeId={employee.id}
          employeeName={employee.name}
          employeeCode={employee.employeeCode}
        />
      </div>

      <EmployeeLifecycleCard employeeId={employee.id} />
    </div>
  );
}
