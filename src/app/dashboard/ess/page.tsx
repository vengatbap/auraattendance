"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Calendar, Clock, FileText, FileCheck, User, Loader2, Download } from "lucide-react";
import { toast } from "sonner";

interface EssPayload {
  linked: boolean;
  employee: {
    id: string;
    name: string;
    employeeCode: string;
    designation: string | null;
    status: string;
    joiningDate: string | null;
    nationality: string;
  } | null;
  leaveBalances?: Array<{
    balance: { id: string; allocatedDays: number; usedDays: number; pendingDays: number };
    type: { name: string; code: string };
    available: number;
  }>;
  payslips?: Array<{
    id: string;
    payrollRunId: string;
    payslipNumber: string;
    periodStart: string;
    periodEnd: string;
    currency: string;
    netPay: string;
  }>;
  documents?: Array<{
    id: string;
    documentType: string;
    documentNumber: string;
    title: string;
    expiryDate: string | null;
    status: string;
  }>;
  recentAttendance?: Array<{
    log: { id: string; date: string; checkInTime: string | null; checkOutTime: string | null; status: string };
  }>;
}

export default function EmployeeSelfServicePage() {
  const [data, setData] = useState<EssPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/ess/me");
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) {
          throw new Error(json?.message || "Failed to load self-service profile");
        }
        setData(json.data);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to load ESS portal");
      } finally {
        setLoading(false);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="size-8 animate-spin text-blue-500" />
      </div>
    );
  }

  if (!data?.linked || !data.employee) {
    return (
      <Card className="bg-[#121214] border-zinc-800 rounded-2xl max-w-xl mx-auto">
        <CardHeader>
          <CardTitle className="text-white flex items-center gap-2">
            <User className="size-5 text-blue-500" />
            Employee Self-Service (ESS)
          </CardTitle>
          <CardDescription className="text-zinc-400">
            Your user login is not yet linked to an employee profile in this organization. Ask HR to link your account in Employee Management to view your personal attendance, leave balances, documents, and payslips here.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const emp = data.employee;

  return (
    <div className="space-y-6">
      <div className="bg-[#121214] border border-zinc-800 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-blue-400">Employee Self-Service</p>
          <h1 className="text-2xl font-bold text-white mt-1">{emp.name}</h1>
          <p className="text-xs text-zinc-400 mt-1">
            {emp.employeeCode} • {emp.designation || "Staff Member"} • Joined {emp.joiningDate || "—"}
          </p>
        </div>
        <Link href="/dashboard/leave/requests">
          <Button className="bg-blue-600 hover:bg-blue-500 text-xs font-bold">
            <Calendar className="size-3.5 mr-1.5" /> View / Request Leave
          </Button>
        </Link>
      </div>

      {/* Leave Balances */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(data.leaveBalances || []).map((lb) => (
          <Card key={lb.balance.id} className="bg-[#121214] border-zinc-800 rounded-2xl">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-white">{lb.type.name}</CardTitle>
              <CardDescription className="text-xs text-zinc-500">{lb.type.code}</CardDescription>
            </CardHeader>
            <CardContent className="flex items-end justify-between">
              <div>
                <p className="text-3xl font-black text-blue-400">{lb.available}</p>
                <p className="text-[11px] text-zinc-500">Available Days</p>
              </div>
              <div className="text-right text-[11px] text-zinc-400 space-y-0.5">
                <p>Allocated: {lb.balance.allocatedDays}</p>
                <p>Used: {lb.balance.usedDays}</p>
                <p>Pending: {lb.balance.pendingDays}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Attendance */}
        <Card className="bg-[#121214] border-zinc-800 rounded-2xl">
          <CardHeader>
            <CardTitle className="text-base text-white flex items-center gap-2">
              <Clock className="size-4 text-blue-400" /> My Recent Attendance
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {(data.recentAttendance || []).length === 0 ? (
              <p className="text-zinc-500">No attendance punches recorded yet.</p>
            ) : (
              (data.recentAttendance || []).slice(0, 8).map(({ log }) => (
                <div key={log.id} className="flex items-center justify-between py-2 border-b border-zinc-800/70">
                  <span className="font-mono text-zinc-300">{log.date}</span>
                  <span className="text-zinc-400">
                    {log.checkInTime ? new Date(log.checkInTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"} →{" "}
                    {log.checkOutTime ? new Date(log.checkOutTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}
                  </span>
                  <span className="uppercase text-[10px] font-bold text-emerald-400">{log.status}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Payslips */}
        <Card className="bg-[#121214] border-zinc-800 rounded-2xl">
          <CardHeader>
            <CardTitle className="text-base text-white flex items-center gap-2">
              <FileText className="size-4 text-blue-400" /> My Payslips
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {(data.payslips || []).length === 0 ? (
              <p className="text-zinc-500">No finalized payslips issued yet.</p>
            ) : (
              (data.payslips || []).map((ps) => (
                <div key={ps.id} className="flex items-center justify-between py-2 border-b border-zinc-800/70">
                  <div>
                    <p className="font-bold text-white">{ps.payslipNumber}</p>
                    <p className="text-[11px] text-zinc-500">
                      {ps.periodStart} to {ps.periodEnd}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-bold text-emerald-400">
                      {ps.currency} {ps.netPay}
                    </span>
                    <a
                      href={`/api/payroll/runs/${ps.payrollRunId}/payslips/${emp.id}/pdf`}
                      className="text-blue-400 hover:text-blue-300 inline-flex items-center gap-1"
                    >
                      <Download className="size-3.5" /> PDF
                    </a>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Documents */}
      <Card className="bg-[#121214] border-zinc-800 rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base text-white flex items-center gap-2">
            <FileCheck className="size-4 text-blue-400" /> My Documents &amp; Expiry Status
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {(data.documents || []).length === 0 ? (
            <p className="text-zinc-500">No documents uploaded on your profile yet.</p>
          ) : (
            (data.documents || []).map((doc) => (
              <div key={doc.id} className="flex items-center justify-between py-2 border-b border-zinc-800/70">
                <div>
                  <span className="font-bold text-white">{doc.title}</span>{" "}
                  <span className="text-zinc-500 font-mono">({doc.documentType} • {doc.documentNumber})</span>
                </div>
                <span className="text-zinc-400">
                  Expires: {doc.expiryDate || "N/A"} ({doc.status})
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
