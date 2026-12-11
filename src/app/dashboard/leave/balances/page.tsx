"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Plus, RefreshCw, BookOpenCheck } from "lucide-react";
import { toast } from "sonner";

interface EmployeeOption {
  id: string;
  name: string;
  employeeCode: string;
}

interface LeaveTypeOption {
  id: string;
  code: string;
  name: string;
}

interface LedgerRow {
  transaction: {
    id: string;
    year: number;
    transactionType: string;
    daysDelta: string;
    reason: string | null;
    createdAt: string;
    balanceSnapshot: {
      allocatedDays?: number;
      carriedForwardDays?: number;
      usedDays?: number;
      pendingDays?: number;
    };
  };
  employee: { id: string; name: string; employeeCode: string };
  leaveType: { id: string; code: string; name: string };
}

export default function LeaveBalancesPage() {
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveTypeOption[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    employeeId: "",
    leaveTypeId: "",
    year: new Date().getFullYear(),
    transactionType: "ALLOCATION" as "ALLOCATION" | "CARRY_FORWARD" | "ADJUSTMENT" | "ENCASHMENT",
    daysDelta: 1,
    reason: "",
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [empRes, typeRes, ledgerRes] = await Promise.all([
        fetch("/api/employees"),
        fetch("/api/leave/types"),
        fetch("/api/leave/ledger?limit=100"),
      ]);
      const [empJson, typeJson, ledgerJson] = await Promise.all([
        empRes.json().catch(() => null),
        typeRes.json().catch(() => null),
        ledgerRes.json().catch(() => null),
      ]);

      const empList: EmployeeOption[] = empJson?.data || [];
      const typeList: LeaveTypeOption[] = typeJson?.data || [];
      setEmployees(empList);
      setLeaveTypes(typeList);
      setLedger(ledgerJson?.data || []);

      setForm((prev) => ({
        ...prev,
        employeeId: prev.employeeId || empList[0]?.id || "",
        leaveTypeId: prev.leaveTypeId || typeList[0]?.id || "",
      }));
    } catch {
      toast.error("Failed to load leave ledger data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  async function handleAdjust(e: React.FormEvent) {
    e.preventDefault();
    if (!form.employeeId || !form.leaveTypeId || !form.reason.trim()) {
      toast.error("Select employee, leave type, and provide an audit reason.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/leave/balances/adjust", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          daysDelta: Number(form.daysDelta),
          year: Number(form.year),
          reason: form.reason.trim(),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || json?.error || "Adjustment failed");
      }
      toast.success("Leave balance updated and recorded in immutable ledger");
      setForm((prev) => ({ ...prev, reason: "" }));
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to adjust balance");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <BookOpenCheck className="size-6 text-blue-500" />
            Leave Balances &amp; Immutable Ledger
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            Every allocation, carry-forward, approval debit, refund, and encashment is persisted as an auditable ledger entry.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadData()} className="border-zinc-800 text-zinc-300">
          <RefreshCw className="size-3.5 mr-1.5" /> Refresh
        </Button>
      </div>

      <Card className="bg-[#121214] border-zinc-800 rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base text-white">Post Ledger Balance Adjustment</CardTitle>
          <CardDescription className="text-xs text-zinc-400">
            Allocate annual days, post year-end carry-forward, record leave encashment, or apply manual adjustments.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAdjust} className="grid grid-cols-1 md:grid-cols-6 gap-4 items-end">
            <div className="md:col-span-2 space-y-1.5">
              <Label className="text-xs text-zinc-300">Employee</Label>
              <select
                value={form.employeeId}
                onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.employeeCode})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-300">Leave Type</Label>
              <select
                value={form.leaveTypeId}
                onChange={(e) => setForm({ ...form, leaveTypeId: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
              >
                {leaveTypes.map((lt) => (
                  <option key={lt.id} value={lt.id}>
                    {lt.name} ({lt.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-300">Transaction</Label>
              <select
                value={form.transactionType}
                onChange={(e) =>
                  setForm({
                    ...form,
                    transactionType: e.target.value as typeof form.transactionType,
                  })
                }
                className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
              >
                <option value="ALLOCATION">Allocation (+)</option>
                <option value="CARRY_FORWARD">Carry Forward (+)</option>
                <option value="ADJUSTMENT">Manual Adjustment (+/-)</option>
                <option value="ENCASHMENT">Leave Encashment (-)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-300">Days Delta</Label>
              <Input
                type="number"
                step="0.5"
                value={form.daysDelta}
                onChange={(e) => setForm({ ...form, daysDelta: parseFloat(e.target.value) || 0 })}
                className="bg-zinc-950 border-zinc-800 text-zinc-100 h-10 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-300">Year</Label>
              <Input
                type="number"
                value={form.year}
                onChange={(e) => setForm({ ...form, year: parseInt(e.target.value, 10) || new Date().getFullYear() })}
                className="bg-zinc-950 border-zinc-800 text-zinc-100 h-10 text-xs"
              />
            </div>

            <div className="md:col-span-5 space-y-1.5">
              <Label className="text-xs text-zinc-300">Audit Reason *</Label>
              <Input
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder="e.g. FY2026 annual entitlement allocation per Bahrain Labour Law Art. 58"
                className="bg-zinc-950 border-zinc-800 text-zinc-100 h-10 text-xs"
              />
            </div>

            <Button type="submit" disabled={submitting} className="bg-blue-600 hover:bg-blue-500 h-10 text-xs font-bold">
              {submitting ? <Loader2 className="size-4 animate-spin mr-1.5" /> : <Plus className="size-4 mr-1.5" />}
              Post Entry
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="bg-[#121214] border border-zinc-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">Immutable Leave Ledger ({ledger.length})</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-zinc-900/60 text-zinc-400 uppercase border-b border-zinc-800">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Leave Type</th>
                <th className="px-4 py-3">Transaction</th>
                <th className="px-4 py-3 text-right">Delta</th>
                <th className="px-4 py-3">Snapshot (Alloc / CF / Used / Pend)</th>
                <th className="px-4 py-3">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-zinc-500">
                    Loading ledger...
                  </td>
                </tr>
              ) : ledger.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-zinc-500">
                    No leave ledger transactions recorded yet.
                  </td>
                </tr>
              ) : (
                ledger.map(({ transaction, employee, leaveType }) => (
                  <tr key={transaction.id} className="hover:bg-zinc-900/40">
                    <td className="px-4 py-3 font-mono text-zinc-400">
                      {new Date(transaction.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-white font-semibold">
                      {employee.name} <span className="text-zinc-500 font-mono">({employee.employeeCode})</span>
                    </td>
                    <td className="px-4 py-3 text-zinc-300">{leaveType.name}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-200 font-mono text-[10px]">
                        {transaction.transactionType}
                      </span>
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono font-bold ${
                        Number(transaction.daysDelta) >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {Number(transaction.daysDelta) > 0 ? `+${transaction.daysDelta}` : transaction.daysDelta}
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-400">
                      {transaction.balanceSnapshot?.allocatedDays ?? 0} /{" "}
                      {transaction.balanceSnapshot?.carriedForwardDays ?? 0} /{" "}
                      {transaction.balanceSnapshot?.usedDays ?? 0} /{" "}
                      {transaction.balanceSnapshot?.pendingDays ?? 0}
                    </td>
                    <td className="px-4 py-3 text-zinc-400 max-w-xs truncate">{transaction.reason || "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
