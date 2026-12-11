"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, ShieldCheck, Unlock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

interface PinStatus {
  hasPin: boolean;
  enabled: boolean;
  failedAttempts: number;
  lockedUntil: string | null;
  lastUsedAt: string | null;
}

export function EmployeePinCard({
  employeeId,
  employeeCode,
}: {
  employeeId: string;
  employeeCode: string;
}) {
  const [status, setStatus] = useState<PinStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [error, setError] = useState("");

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/employees/${employeeId}/pin`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Failed to fetch PIN status");
      setStatus(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load PIN status");
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchStatus();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchStatus]);

  async function handleSavePin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!/^\d{4,8}$/.test(pin)) {
      setError("PIN must be 4 to 8 numeric digits.");
      return;
    }
    if (pin !== confirmPin) {
      setError("PIN entries do not match.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/employees/${employeeId}/pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin, enabled: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Failed to save PIN");
      setPin("");
      setConfirmPin("");
      toast.success("Kiosk fallback PIN saved");
      await fetchStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save PIN";
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleEnabled() {
    if (!status) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/employees/${employeeId}/pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !status.enabled }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Failed to update PIN status");
      toast.success(status.enabled ? "PIN fallback disabled" : "PIN fallback enabled");
      await fetchStatus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleUnlock() {
    setSaving(true);
    try {
      const res = await fetch(`/api/employees/${employeeId}/pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unlock: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Failed to unlock PIN");
      toast.success("PIN lockout cleared");
      await fetchStatus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unlock failed");
    } finally {
      setSaving(false);
    }
  }

  const isLocked = Boolean(status?.lockedUntil && new Date(status.lockedUntil) > new Date());

  return (
    <Card className="bg-slate-900 border-slate-800 text-slate-100">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="size-5 text-blue-400" />
            <CardTitle className="text-lg">Kiosk Fallback PIN</CardTitle>
          </div>
          {!loading && status && (
            <Badge
              variant="outline"
              className={
                isLocked
                  ? "border-rose-500/30 bg-rose-500/10 text-rose-400"
                  : status.hasPin && status.enabled
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                    : "border-slate-700 bg-slate-800 text-slate-400"
              }
            >
              {isLocked
                ? "Locked"
                : status.hasPin && status.enabled
                  ? "PIN Active"
                  : status.hasPin
                    ? "PIN Disabled"
                    : "Not Set"}
            </Badge>
          )}
        </div>
        <CardDescription className="text-slate-400">
          Used with employee code <span className="font-mono text-slate-200">{employeeCode}</span>{" "}
          when face verification is unavailable online.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading ? (
          <div className="flex items-center gap-2 text-xs text-slate-400 py-4">
            <Loader2 className="size-4 animate-spin" /> Loading PIN credential status...
          </div>
        ) : (
          <>
            {error && (
              <div className="rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {error}
              </div>
            )}

            <form onSubmit={handleSavePin} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="new-pin">
                    {status?.hasPin ? "Rotate PIN (4-8 digits)" : "New PIN (4-8 digits)"}
                  </Label>
                  <Input
                    id="new-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    placeholder="••••••"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                    className="bg-slate-950 border-slate-800"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="confirm-pin">Confirm PIN</Label>
                  <Input
                    id="confirm-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    placeholder="••••••"
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ""))}
                    className="bg-slate-950 border-slate-800"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="submit"
                  disabled={saving || !pin}
                  className="bg-blue-600 hover:bg-blue-500 text-white"
                >
                  <ShieldCheck className="size-4 mr-1.5" />
                  {saving ? "Saving..." : status?.hasPin ? "Update PIN" : "Set PIN"}
                </Button>

                {status?.hasPin && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving}
                    onClick={handleToggleEnabled}
                    className="border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-800"
                  >
                    {status.enabled ? "Disable PIN" : "Enable PIN"}
                  </Button>
                )}

                {isLocked && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving}
                    onClick={handleUnlock}
                    className="border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
                  >
                    <Unlock className="size-4 mr-1.5" /> Unlock Account
                  </Button>
                )}
              </div>
            </form>
          </>
        )}
      </CardContent>
    </Card>
  );
}
