"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowLeft, Calendar, Loader2 } from "lucide-react";
import { toast } from "sonner";

export default function NewPayrollPeriodPage() {
  const router = useRouter();
  const now = new Date();
  const defaultYear = now.getFullYear();
  const defaultMonth = String(now.getMonth() + 1).padStart(2, "0");
  const lastDay = new Date(defaultYear, now.getMonth() + 1, 0).getDate();

  const [name, setName] = useState(
    `${now.toLocaleString("en-US", { month: "long" })} ${defaultYear}`
  );
  const [periodStart, setPeriodStart] = useState(`${defaultYear}-${defaultMonth}-01`);
  const [periodEnd, setPeriodEnd] = useState(
    `${defaultYear}-${defaultMonth}-${String(lastDay).padStart(2, "0")}`
  );
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !periodStart || !periodEnd) {
      toast.error("All fields are required");
      return;
    }
    if (periodEnd < periodStart) {
      toast.error("Period end date must be on or after start date");
      return;
    }

    setSubmitting(true);
    try {
      const periodRes = await fetch("/api/payroll/periods", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          periodStart,
          periodEnd,
        }),
      });
      const periodJson = await periodRes.json().catch(() => null);
      if (!periodRes.ok || !periodJson?.success) {
        throw new Error(periodJson?.message || periodJson?.error || "Failed to create payroll period");
      }

      const periodId = periodJson.data.id as string;

      // Automatically initialize the DRAFT payroll run for the new period
      const runRes = await fetch("/api/payroll/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payrollPeriodId: periodId }),
      });
      const runJson = await runRes.json().catch(() => null);

      toast.success("Payroll period created successfully");
      if (runRes.ok && runJson?.data?.id) {
        router.push(`/dashboard/payroll/runs/${runJson.data.id}`);
      } else {
        router.push("/dashboard/payroll/runs");
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create payroll period");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/dashboard/payroll">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="h-4 w-4 mr-1" /> Back to Payroll
          </Button>
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Calendar className="h-5 w-5 text-blue-600" />
            Create Payroll Period
          </CardTitle>
          <CardDescription>
            Define a non-overlapping date range and initialize a draft payroll run.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="period-name">Period Name *</Label>
              <Input
                id="period-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. April 2026"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="period-start">Start Date *</Label>
                <Input
                  id="period-start"
                  type="date"
                  value={periodStart}
                  onChange={(e) => setPeriodStart(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="period-end">End Date *</Label>
                <Input
                  id="period-end"
                  type="date"
                  value={periodEnd}
                  onChange={(e) => setPeriodEnd(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <Button type="submit" disabled={submitting}>
                {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Create Period &amp; Draft Run
              </Button>
              <Link href="/dashboard/payroll">
                <Button type="button" variant="outline">
                  Cancel
                </Button>
              </Link>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
