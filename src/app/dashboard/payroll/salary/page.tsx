"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowLeft, Loader2, Save, Wallet } from "lucide-react";
import { toast } from "sonner";

interface EmployeeOption {
  id: string;
  name: string;
  employeeCode: string;
  isActive: boolean;
}

interface SalarySettingRow {
  id: string;
  employeeId: string;
  basicSalary: string;
  currency: string;
  payFrequency: string;
  workingDaysPerPeriod: number;
  overtimeRatePerHour: string;
  fixedAllowance: string;
  fixedDeduction: string;
  effectiveFrom: string;
  effectiveTo: string | null;
}

const CURRENCIES = [
  { code: "BHD", label: "BHD (Bahraini Dinar — 3 decimals)" },
  { code: "SAR", label: "SAR (Saudi Riyal — 2 decimals)" },
  { code: "AED", label: "AED (UAE Dirham — 2 decimals)" },
  { code: "QAR", label: "QAR (Qatari Riyal — 2 decimals)" },
  { code: "KWD", label: "KWD (Kuwaiti Dinar — 3 decimals)" },
  { code: "OMR", label: "OMR (Omani Rial — 3 decimals)" },
  { code: "INR", label: "INR (Indian Rupee — 2 decimals)" },
  { code: "USD", label: "USD (US Dollar — 2 decimals)" },
];

export default function PayrollSalarySettingsPage() {
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [currentSalary, setCurrentSalary] = useState<SalarySettingRow | null>(null);
  const [loadingSalary, setLoadingSalary] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    basicSalary: "",
    currency: "BHD",
    payFrequency: "MONTHLY",
    workingDaysPerPeriod: 26,
    overtimeRatePerHour: "0",
    fixedAllowance: "0",
    fixedDeduction: "0",
    effectiveFrom: new Date().toISOString().split("T")[0],
  });

  useEffect(() => {
    async function loadEmployees() {
      setError(null);
      try {
        const res = await fetch("/api/employees");
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) {
          throw new Error(json?.message || json?.error || "Failed to load employees");
        }
        const active = (json.data || []).filter((e: EmployeeOption) => e.isActive);
        setEmployees(active);
        if (active.length > 0) {
          setSelectedEmployeeId(active[0].id);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to load employees";
        setError(msg);
        toast.error(msg);
      } finally {
        setLoading(false);
      }
    }
    void loadEmployees();
  }, []);

  useEffect(() => {
    if (!selectedEmployeeId) return;
    async function loadSalary() {
      setLoadingSalary(true);
      try {
        const res = await fetch(`/api/payroll/salary/${selectedEmployeeId}`);
        const json = await res.json().catch(() => null);
        if (res.ok && json?.data) {
          const s = json.data as SalarySettingRow;
          setCurrentSalary(s);
          setForm({
            basicSalary: s.basicSalary,
            currency: s.currency || "BHD",
            payFrequency: s.payFrequency || "MONTHLY",
            workingDaysPerPeriod: s.workingDaysPerPeriod ?? 26,
            overtimeRatePerHour: s.overtimeRatePerHour || "0",
            fixedAllowance: s.fixedAllowance || "0",
            fixedDeduction: s.fixedDeduction || "0",
            effectiveFrom: s.effectiveFrom || new Date().toISOString().split("T")[0],
          });
        } else {
          setCurrentSalary(null);
          setForm((prev) => ({
            ...prev,
            basicSalary: "",
            overtimeRatePerHour: "0",
            fixedAllowance: "0",
            fixedDeduction: "0",
            effectiveFrom: new Date().toISOString().split("T")[0],
          }));
        }
      } catch {
        setCurrentSalary(null);
      } finally {
        setLoadingSalary(false);
      }
    }
    void loadSalary();
  }, [selectedEmployeeId]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmployeeId || !form.basicSalary.trim()) {
      toast.error("Select an employee and enter a basic salary");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/payroll/salary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId: selectedEmployeeId,
          basicSalary: form.basicSalary.trim(),
          currency: form.currency,
          payFrequency: form.payFrequency,
          workingDaysPerPeriod: Number(form.workingDaysPerPeriod) || 26,
          overtimeRatePerHour: form.overtimeRatePerHour.trim() || "0",
          fixedAllowance: form.fixedAllowance.trim() || "0",
          fixedDeduction: form.fixedDeduction.trim() || "0",
          effectiveFrom: form.effectiveFrom,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || json?.error || "Failed to save salary setting");
      }
      setCurrentSalary(json.data);
      toast.success("Salary configuration saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save salary setting");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <Link href="/dashboard/payroll">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="h-4 w-4 mr-1" /> Back to Payroll
          </Button>
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-blue-600" />
            Employee Salary Settings
          </CardTitle>
          <CardDescription>
            Configure effective-dated employee compensation profiles (supports 3-decimal GCC currencies and 2-decimal INR/USD).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-400">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
            </div>
          ) : employees.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">
              No active employees found. Enroll employees first before configuring salaries.
            </p>
          ) : (
            <form onSubmit={handleSave} className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="employee-select">Employee *</Label>
                <select
                  id="employee-select"
                  value={selectedEmployeeId}
                  onChange={(e) => setSelectedEmployeeId(e.target.value)}
                  className="w-full h-10 px-3 rounded-md border bg-background text-sm"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.employeeCode})
                    </option>
                  ))}
                </select>
                {loadingSalary ? (
                  <p className="text-xs text-muted-foreground">Loading current salary record...</p>
                ) : currentSalary ? (
                  <p className="text-xs text-emerald-600">
                    Active profile effective from {currentSalary.effectiveFrom} ({currentSalary.currency} {currentSalary.basicSalary})
                  </p>
                ) : (
                  <p className="text-xs text-amber-600">No active salary profile yet for this employee.</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="currency">Currency *</Label>
                  <select
                    id="currency"
                    value={form.currency}
                    onChange={(e) => setForm({ ...form, currency: e.target.value })}
                    className="w-full h-10 px-3 rounded-md border bg-background text-sm"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="pay-frequency">Pay Frequency *</Label>
                  <select
                    id="pay-frequency"
                    value={form.payFrequency}
                    onChange={(e) => setForm({ ...form, payFrequency: e.target.value })}
                    className="w-full h-10 px-3 rounded-md border bg-background text-sm"
                  >
                    <option value="MONTHLY">Monthly</option>
                    <option value="BIWEEKLY">Bi-Weekly</option>
                    <option value="WEEKLY">Weekly</option>
                    <option value="DAILY">Daily</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="basic-salary">Basic Salary *</Label>
                  <Input
                    id="basic-salary"
                    value={form.basicSalary}
                    onChange={(e) => setForm({ ...form, basicSalary: e.target.value })}
                    placeholder={form.currency === "BHD" ? "500.000" : "25000.00"}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="working-days">Working Days per Period *</Label>
                  <Input
                    id="working-days"
                    type="number"
                    min={1}
                    max={31}
                    value={form.workingDaysPerPeriod}
                    onChange={(e) => setForm({ ...form, workingDaysPerPeriod: parseInt(e.target.value, 10) || 26 })}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="fixed-allowance">Fixed Allowance</Label>
                  <Input
                    id="fixed-allowance"
                    value={form.fixedAllowance}
                    onChange={(e) => setForm({ ...form, fixedAllowance: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="fixed-deduction">Fixed Deduction</Label>
                  <Input
                    id="fixed-deduction"
                    value={form.fixedDeduction}
                    onChange={(e) => setForm({ ...form, fixedDeduction: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ot-rate">Overtime Rate / Hour</Label>
                  <Input
                    id="ot-rate"
                    value={form.overtimeRatePerHour}
                    onChange={(e) => setForm({ ...form, overtimeRatePerHour: e.target.value })}
                  />
                </div>
              </div>

              <div className="space-y-2 max-w-xs">
                <Label htmlFor="effective-from">Effective From *</Label>
                <Input
                  id="effective-from"
                  type="date"
                  value={form.effectiveFrom}
                  onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })}
                  required
                />
              </div>

              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                Save Salary Configuration
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
