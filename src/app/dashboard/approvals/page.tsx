"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CheckCircle2, XCircle, ShieldCheck, Layers, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";

interface ApprovalStep {
  id: string;
  level: number;
  label: string;
  requiredRole: string;
  status: string;
  comment: string | null;
  decidedAt: string | null;
}

interface ApprovalRequestItem {
  id: string;
  entityType: string;
  title: string;
  summary: string | null;
  currentLevel: number;
  totalLevels: number;
  status: string;
  createdAt: string;
  employee?: { name: string; employeeCode: string } | null;
  steps: ApprovalStep[];
}

interface PolicyItem {
  id: string;
  entityType: string;
  name: string;
  levels: Array<{ level: number; label: string; approverRole: "manager" | "admin" | "super_admin"; escalateAfterHours?: number }>;
}

export default function ApprovalsPage() {
  const [requests, setRequests] = useState<ApprovalRequestItem[]>([]);
  const [policies, setPolicies] = useState<PolicyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [savingPolicy, setSavingPolicy] = useState(false);

  const [policyEntity, setPolicyEntity] = useState<"LEAVE" | "ATTENDANCE_ADJUSTMENT" | "OVERTIME" | "SHIFT_SWAP" | "PROFILE_CHANGE">("LEAVE");
  const [policyName, setPolicyName] = useState("Standard 2-Level Leave Approval");
  const [level1Role, setLevel1Role] = useState<"manager" | "admin">("manager");
  const [level2Role, setLevel2Role] = useState<"none" | "admin" | "super_admin">("admin");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [reqRes, polRes] = await Promise.all([
        fetch("/api/approvals/requests"),
        fetch("/api/approvals/policies"),
      ]);
      const [reqJson, polJson] = await Promise.all([
        reqRes.json().catch(() => null),
        polRes.json().catch(() => null),
      ]);
      setRequests(reqJson?.data || []);
      setPolicies(polJson?.data || []);
    } catch {
      toast.error("Failed to load approvals");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAll]);

  async function handleAction(id: string, action: "approve" | "reject") {
    let comment = "";
    if (action === "reject") {
      comment = window.prompt("Enter mandatory rejection reason:") || "";
      if (!comment.trim()) {
        toast.error("Rejection reason is required");
        return;
      }
    }

    setBusyId(id);
    try {
      const res = await fetch(`/api/approvals/requests/${id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, comment: comment || undefined }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || json?.error || `Failed to ${action}`);
      }
      toast.success(`Request ${action === "approve" ? "approved" : "rejected"}`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSavePolicy(e: React.FormEvent) {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      const levels: Array<{ level: number; label: string; approverRole: "manager" | "admin" | "super_admin"; escalateAfterHours: number }> = [
        { level: 1, label: "Level 1 Review", approverRole: level1Role, escalateAfterHours: 48 },
      ];
      if (level2Role !== "none") {
        levels.push({ level: 2, label: "Level 2 Final Sign-Off", approverRole: level2Role, escalateAfterHours: 72 });
      }

      const res = await fetch("/api/approvals/policies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityType: policyEntity,
          name: policyName.trim() || `${policyEntity} Policy`,
          levels,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || json?.error || "Failed to save policy");
      }
      toast.success("Multi-level approval policy saved");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save policy");
    } finally {
      setSavingPolicy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <ShieldCheck className="size-6 text-blue-500" />
            Multi-Level Approval Inbox &amp; Governance
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            Configurable approval hierarchies with strict Maker-Checker separation (self-approval blocked server-side).
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadAll()} className="border-zinc-800 text-zinc-300">
          <RefreshCw className="size-3.5 mr-1.5" /> Refresh
        </Button>
      </div>

      {/* Policy Configurator */}
      <Card className="bg-[#121214] border-zinc-800 rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base text-white flex items-center gap-2">
            <Layers className="size-4 text-blue-400" />
            Configure Multi-Level Approval Chain
          </CardTitle>
          <CardDescription className="text-xs text-zinc-400">
            Define sequential approver roles per workflow domain (Manager → HR/Admin → Super Admin).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleSavePolicy} className="grid grid-cols-1 md:grid-cols-5 gap-4 items-end">
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-300">Workflow Domain</Label>
              <select
                value={policyEntity}
                onChange={(e) => setPolicyEntity(e.target.value as typeof policyEntity)}
                className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
              >
                <option value="LEAVE">Leave Requests</option>
                <option value="ATTENDANCE_ADJUSTMENT">Attendance Adjustments</option>
                <option value="OVERTIME">Overtime Requests</option>
                <option value="SHIFT_SWAP">Shift Swaps</option>
                <option value="PROFILE_CHANGE">Employee Profile Changes</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-300">Policy Name</Label>
              <Input
                value={policyName}
                onChange={(e) => setPolicyName(e.target.value)}
                className="bg-zinc-950 border-zinc-800 text-zinc-100 h-10 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-300">Level 1 Approver</Label>
              <select
                value={level1Role}
                onChange={(e) => setLevel1Role(e.target.value as "manager" | "admin")}
                className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
              >
                <option value="manager">Reporting Manager</option>
                <option value="admin">HR / Admin</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-300">Level 2 Approver</Label>
              <select
                value={level2Role}
                onChange={(e) => setLevel2Role(e.target.value as "none" | "admin" | "super_admin")}
                className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
              >
                <option value="none">Single-Level Only</option>
                <option value="admin">HR / Organization Admin</option>
                <option value="super_admin">Executive / Super Admin</option>
              </select>
            </div>
            <Button type="submit" disabled={savingPolicy} className="bg-blue-600 hover:bg-blue-500 h-10 text-xs font-bold">
              {savingPolicy && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
              Save Policy
            </Button>
          </form>

          {policies.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-2 border-t border-zinc-800/70">
              {policies.map((p) => (
                <span key={p.id} className="px-3 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-300">
                  <strong className="text-white">{p.entityType}</strong>: {p.levels.map((l) => `L${l.level} (${l.approverRole})`).join(" → ")}
                </span>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Requests Inbox */}
      <div className="bg-[#121214] border border-zinc-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-800">
          <h2 className="text-sm font-bold text-white">Approval Queue ({requests.length})</h2>
        </div>
        {loading ? (
          <div className="py-12 text-center text-zinc-500 text-sm">Loading approval queue...</div>
        ) : requests.length === 0 ? (
          <div className="py-12 text-center text-zinc-500 text-sm">No approval requests in queue.</div>
        ) : (
          <div className="divide-y divide-zinc-800/70">
            {requests.map((req) => (
              <div key={req.id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20 text-[10px] font-bold">
                      {req.entityType}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-200 text-[10px] font-bold">
                      {req.status} (Step {req.currentLevel}/{req.totalLevels})
                    </span>
                    <span className="text-xs text-zinc-500">{new Date(req.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-sm font-bold text-white">{req.title}</p>
                  {req.summary && <p className="text-xs text-zinc-400">{req.summary}</p>}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {req.steps.map((s) => (
                      <span
                        key={s.id}
                        className={`text-[10px] px-2 py-0.5 rounded border ${
                          s.status === "APPROVED"
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                            : s.status === "REJECTED"
                            ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                            : "border-zinc-700 bg-zinc-900 text-zinc-400"
                        }`}
                      >
                        L{s.level}: {s.label} ({s.requiredRole}) — {s.status}
                      </span>
                    ))}
                  </div>
                </div>

                {req.status === "PENDING" && (
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      disabled={busyId === req.id}
                      onClick={() => void handleAction(req.id, "approve")}
                      className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs"
                    >
                      <CheckCircle2 className="size-3.5 mr-1" /> Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === req.id}
                      onClick={() => void handleAction(req.id, "reject")}
                      className="border-rose-500/40 text-rose-400 hover:bg-rose-500/10 text-xs"
                    >
                      <XCircle className="size-3.5 mr-1" /> Reject
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
