"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";

type LeaveRequestUI = {
  request: { id: string; startDate: string; endDate: string; requestedDays: number; status: string };
  employee: { name?: string; firstName?: string; lastName?: string };
  type: { name: string };
};

export default function LeaveRequestsPage() {
  const [requests, setRequests] = useState<LeaveRequestUI[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  async function load() {
    setError(null);
    try {
      const res = await fetch("/api/leave/requests");
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.message || data?.error || "Failed to load leave requests");
      }
      setRequests(data?.data || []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load leave requests";
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const handleAction = async (id: string, action: "approve" | "reject" | "cancel", reason?: string) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/leave/requests/${id}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "reject" ? { reason } : {}),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        throw new Error(json?.message || json?.error || `Failed to ${action} request`);
      }
      toast.success(`Leave request ${action === "approve" ? "approved" : action === "reject" ? "rejected" : "cancelled"}`);
      setRejectTargetId(null);
      setRejectReason("");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to ${action} request`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-[#121214] border border-zinc-800 rounded-xl overflow-hidden">
      {error && (
        <div className="m-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300 flex items-center justify-between">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={() => void load()} className="h-7 border-red-500/40 bg-transparent text-red-200">
            Retry
          </Button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="text-xs text-zinc-400 bg-zinc-900/50 uppercase border-b border-zinc-800">
            <tr>
              <th className="px-6 py-4 font-medium">Employee</th>
              <th className="px-6 py-4 font-medium">Type</th>
              <th className="px-6 py-4 font-medium">Dates</th>
              <th className="px-6 py-4 font-medium">Days</th>
              <th className="px-6 py-4 font-medium">Status</th>
              <th className="px-6 py-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-6 py-8 text-center text-zinc-500">
                  Loading leave requests...
                </td>
              </tr>
            ) : requests.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-8 text-center text-zinc-500">
                  No requests found
                </td>
              </tr>
            ) : (
              requests.map((r) => (
                <tr key={r.request.id} className="hover:bg-zinc-800/50 transition-colors">
                  <td className="px-6 py-4 text-white">
                    {r.employee.name || `${r.employee.firstName || ""} ${r.employee.lastName || ""}`.trim() || "Unknown"}
                  </td>
                  <td className="px-6 py-4 text-zinc-300">{r.type.name}</td>
                  <td className="px-6 py-4 text-zinc-300">
                    {r.request.startDate} to {r.request.endDate}
                  </td>
                  <td className="px-6 py-4 text-zinc-300">{r.request.requestedDays}</td>
                  <td className="px-6 py-4">
                    <span className="px-2 py-1 bg-zinc-800 text-zinc-300 rounded text-xs">
                      {r.request.status}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right space-x-2">
                    {r.request.status === "PENDING" && (
                      <>
                        <Button
                          size="sm"
                          disabled={busyId === r.request.id}
                          onClick={() => handleAction(r.request.id, "approve")}
                          className="bg-emerald-600/10 text-emerald-500 hover:bg-emerald-600/20"
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          disabled={busyId === r.request.id}
                          onClick={() => {
                            setRejectTargetId(r.request.id);
                            setRejectReason("");
                          }}
                          className="bg-red-600/10 text-red-500 hover:bg-red-600/20"
                        >
                          Reject
                        </Button>
                      </>
                    )}
                    {r.request.status === "APPROVED" && (
                      <Button
                        size="sm"
                        disabled={busyId === r.request.id}
                        onClick={() => handleAction(r.request.id, "cancel")}
                        className="bg-orange-600/10 text-orange-500 hover:bg-orange-600/20"
                      >
                        Cancel
                      </Button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Dialog open={Boolean(rejectTargetId)} onOpenChange={(open) => !open && setRejectTargetId(null)}>
        <DialogContent className="bg-zinc-950 border-zinc-800 text-white">
          <DialogHeader>
            <DialogTitle>Reject Leave Request</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-xs text-zinc-400">Provide an audit reason for rejecting this leave request.</p>
            <Input
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Insufficient team coverage during requested dates"
              className="bg-zinc-900 border-zinc-800 text-white"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectTargetId(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!rejectReason.trim() || Boolean(busyId)}
              onClick={() => rejectTargetId && void handleAction(rejectTargetId, "reject", rejectReason.trim())}
            >
              Confirm Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

