"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Calendar, Clock, Plus, Trash2, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";

interface ShiftTemplate {
  id: string;
  code: string;
  name: string;
  shiftType: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  minRestHours: number;
  isOvernight: boolean;
}

interface ShiftAssignmentRow {
  assignment: { id: string; effectiveDate: string; endDate: string | null; status: string };
  employee: { id: string; name: string; employeeCode: string };
  template: { name: string; code: string; startTime: string; endTime: string };
  site: { name: string } | null;
}

interface HolidayRow {
  id: string;
  date: string;
  name: string;
  countryCode: string | null;
  overtimeMultiplier: string;
}

interface EmployeeOption {
  id: string;
  name: string;
  employeeCode: string;
}

export default function SchedulingPage() {
  const [templates, setTemplates] = useState<ShiftTemplate[]>([]);
  const [assignments, setAssignments] = useState<ShiftAssignmentRow[]>([]);
  const [holidays, setHolidays] = useState<HolidayRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [tplForm, setTplForm] = useState({
    code: "DAY-STD",
    name: "Standard Day Shift",
    shiftType: "STANDARD",
    startTime: "08:00",
    endTime: "17:00",
    breakMinutes: 60,
    minRestHours: 11,
    isOvernight: false,
  });

  const [assignForm, setAssignForm] = useState({
    employeeId: "",
    shiftTemplateId: "",
    effectiveDate: new Date().toISOString().split("T")[0],
    endDate: "",
  });

  const [presetCountry, setPresetCountry] = useState("BH");
  const [presetState, setPresetState] = useState("TN");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, aRes, hRes, eRes] = await Promise.all([
        fetch("/api/scheduling/templates"),
        fetch("/api/scheduling/assignments"),
        fetch("/api/scheduling/holidays"),
        fetch("/api/employees"),
      ]);
      const [tJson, aJson, hJson, eJson] = await Promise.all([
        tRes.json().catch(() => null),
        aRes.json().catch(() => null),
        hRes.json().catch(() => null),
        eRes.json().catch(() => null),
      ]);
      const tList: ShiftTemplate[] = tJson?.data || [];
      const eList: EmployeeOption[] = eJson?.data || [];
      setTemplates(tList);
      setAssignments(aJson?.data || []);
      setHolidays(hJson?.data || []);
      setEmployees(eList);
      setAssignForm((prev) => ({
        ...prev,
        employeeId: prev.employeeId || eList[0]?.id || "",
        shiftTemplateId: prev.shiftTemplateId || tList[0]?.id || "",
      }));
    } catch {
      toast.error("Failed to load scheduling data");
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

  async function createTemplate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/scheduling/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...tplForm,
          isOvernight: tplForm.shiftType === "OVERNIGHT" || tplForm.isOvernight,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.message || "Failed to create template");
      toast.success("Shift template created");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create template");
    } finally {
      setSaving(false);
    }
  }

  async function createAssignment(e: React.FormEvent) {
    e.preventDefault();
    if (!assignForm.employeeId || !assignForm.shiftTemplateId) {
      toast.error("Select employee and shift template");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/scheduling/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId: assignForm.employeeId,
          shiftTemplateId: assignForm.shiftTemplateId,
          effectiveDate: assignForm.effectiveDate,
          endDate: assignForm.endDate || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.message || "Failed to assign shift");
      toast.success("Shift roster assignment published");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Shift conflict or validation error");
    } finally {
      setSaving(false);
    }
  }

  async function seedHolidays() {
    setSaving(true);
    try {
      const res = await fetch("/api/scheduling/holidays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seedPreset: true,
          countryCode: presetCountry,
          regionState: presetCountry === "IN" ? presetState : null,
          year: new Date().getFullYear(),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.message || "Failed to seed holidays");
      toast.success(json.message);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to seed holidays");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <Calendar className="size-6 text-blue-500" />
          Shift &amp; Workforce Scheduling
        </h1>
        <p className="text-xs text-zinc-400 mt-1">
          Configure standard, overnight, rotating, and flexible shifts, publish conflict-checked rosters, and manage GCC/South India public holidays.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Shift Templates */}
        <Card className="bg-[#121214] border-zinc-800 rounded-2xl">
          <CardHeader>
            <CardTitle className="text-base text-white flex items-center gap-2">
              <Clock className="size-4 text-blue-400" /> Shift Templates
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Define working hours, breaks, minimum rest periods, and overnight shifts.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={createTemplate} className="grid grid-cols-2 gap-3">
              <Input
                value={tplForm.code}
                onChange={(e) => setTplForm({ ...tplForm, code: e.target.value })}
                placeholder="Code (e.g. NIGHT-1)"
                className="bg-zinc-950 border-zinc-800 text-xs text-zinc-100 h-9"
              />
              <Input
                value={tplForm.name}
                onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })}
                placeholder="Shift Name"
                className="bg-zinc-950 border-zinc-800 text-xs text-zinc-100 h-9"
              />
              <select
                value={tplForm.shiftType}
                onChange={(e) => setTplForm({ ...tplForm, shiftType: e.target.value })}
                className="h-9 px-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
              >
                <option value="STANDARD">Standard</option>
                <option value="OVERNIGHT">Overnight</option>
                <option value="ROTATING">Rotating</option>
                <option value="SPLIT">Split Shift</option>
                <option value="FLEXIBLE">Flexible</option>
              </select>
              <div className="flex gap-2">
                <Input
                  type="time"
                  value={tplForm.startTime}
                  onChange={(e) => setTplForm({ ...tplForm, startTime: e.target.value })}
                  className="bg-zinc-950 border-zinc-800 text-xs text-zinc-100 h-9"
                />
                <Input
                  type="time"
                  value={tplForm.endTime}
                  onChange={(e) => setTplForm({ ...tplForm, endTime: e.target.value })}
                  className="bg-zinc-950 border-zinc-800 text-xs text-zinc-100 h-9"
                />
              </div>
              <Button type="submit" disabled={saving} size="sm" className="col-span-2 bg-blue-600 hover:bg-blue-500 text-xs">
                {saving ? <Loader2 className="size-3.5 animate-spin mr-1" /> : <Plus className="size-3.5 mr-1" />}
                Create Shift Template
              </Button>
            </form>

            <div className="divide-y divide-zinc-800/70 text-xs pt-2 border-t border-zinc-800">
              {loading ? (
                <p className="text-zinc-500 py-4">Loading...</p>
              ) : templates.length === 0 ? (
                <p className="text-zinc-500 py-4">No shift templates defined yet.</p>
              ) : (
                templates.map((tpl) => (
                  <div key={tpl.id} className="py-2 flex items-center justify-between">
                    <div>
                      <span className="font-bold text-white">{tpl.name}</span>{" "}
                      <span className="font-mono text-zinc-500">({tpl.code} • {tpl.shiftType})</span>
                      <p className="text-[11px] text-zinc-400">
                        {tpl.startTime}–{tpl.endTime} • Break {tpl.breakMinutes}m • Min Rest {tpl.minRestHours}h
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-rose-400 hover:bg-rose-500/10 h-7 px-2"
                      onClick={async () => {
                        await fetch(`/api/scheduling/templates?id=${tpl.id}`, { method: "DELETE" });
                        await loadAll();
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        {/* Public Holidays */}
        <Card className="bg-[#121214] border-zinc-800 rounded-2xl">
          <CardHeader>
            <CardTitle className="text-base text-white flex items-center gap-2">
              <Sparkles className="size-4 text-amber-400" /> Regional Public Holiday Calendar
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              One-click holiday calendar seeding for GCC countries &amp; South Indian states (excluded from leave deductions &amp; applied to 2.0x holiday OT).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <select
                value={presetCountry}
                onChange={(e) => setPresetCountry(e.target.value)}
                className="h-9 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
              >
                <option value="BH">Bahrain (BH)</option>
                <option value="SA">Saudi Arabia (SA)</option>
                <option value="AE">UAE (AE)</option>
                <option value="QA">Qatar (QA)</option>
                <option value="KW">Kuwait (KW)</option>
                <option value="OM">Oman (OM)</option>
                <option value="IN">India (South India)</option>
              </select>
              {presetCountry === "IN" && (
                <select
                  value={presetState}
                  onChange={(e) => setPresetState(e.target.value)}
                  className="h-9 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
                >
                  <option value="TN">Tamil Nadu</option>
                  <option value="KL">Kerala</option>
                  <option value="KA">Karnataka</option>
                  <option value="AP">Andhra Pradesh</option>
                  <option value="TS">Telangana</option>
                </select>
              )}
              <Button size="sm" onClick={seedHolidays} disabled={saving} className="bg-amber-600 hover:bg-amber-500 text-xs">
                Seed {new Date().getFullYear()} Holidays
              </Button>
            </div>

            <div className="divide-y divide-zinc-800/70 text-xs max-h-64 overflow-y-auto pt-2 border-t border-zinc-800">
              {holidays.length === 0 ? (
                <p className="text-zinc-500 py-4">No public holidays configured yet.</p>
              ) : (
                holidays.map((h) => (
                  <div key={h.id} className="py-2 flex items-center justify-between">
                    <div>
                      <span className="font-mono text-amber-300 mr-2">{h.date}</span>
                      <span className="text-white font-semibold">{h.name}</span>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-rose-400 hover:bg-rose-500/10 h-7 px-2"
                      onClick={async () => {
                        await fetch(`/api/scheduling/holidays?id=${h.id}`, { method: "DELETE" });
                        await loadAll();
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Roster Assignments */}
      <Card className="bg-[#121214] border-zinc-800 rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base text-white">Published Roster Assignments (Conflict-Checked)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={createAssignment} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <div className="space-y-1">
              <Label className="text-xs text-zinc-400">Employee</Label>
              <select
                value={assignForm.employeeId}
                onChange={(e) => setAssignForm({ ...assignForm, employeeId: e.target.value })}
                className="w-full h-9 px-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.employeeCode})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-zinc-400">Shift Template</Label>
              <select
                value={assignForm.shiftTemplateId}
                onChange={(e) => setAssignForm({ ...assignForm, shiftTemplateId: e.target.value })}
                className="w-full h-9 px-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.startTime}–{t.endTime})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-zinc-400">Effective From</Label>
              <Input
                type="date"
                value={assignForm.effectiveDate}
                onChange={(e) => setAssignForm({ ...assignForm, effectiveDate: e.target.value })}
                className="bg-zinc-950 border-zinc-800 text-xs text-zinc-100 h-9"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-zinc-400">End Date (optional)</Label>
              <Input
                type="date"
                value={assignForm.endDate}
                onChange={(e) => setAssignForm({ ...assignForm, endDate: e.target.value })}
                className="bg-zinc-950 border-zinc-800 text-xs text-zinc-100 h-9"
              />
            </div>
            <Button type="submit" disabled={saving} className="bg-blue-600 hover:bg-blue-500 h-9 text-xs font-bold">
              Assign Shift
            </Button>
          </form>

          <div className="overflow-x-auto border border-zinc-800 rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-zinc-900/60 text-zinc-400 uppercase border-b border-zinc-800">
                <tr>
                  <th className="px-4 py-2.5">Employee</th>
                  <th className="px-4 py-2.5">Shift</th>
                  <th className="px-4 py-2.5">Dates</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {assignments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-zinc-500">
                      No shift assignments published yet.
                    </td>
                  </tr>
                ) : (
                  assignments.map(({ assignment, employee, template }) => (
                    <tr key={assignment.id}>
                      <td className="px-4 py-2.5 text-white font-semibold">
                        {employee.name} <span className="text-zinc-500 font-mono">({employee.employeeCode})</span>
                      </td>
                      <td className="px-4 py-2.5 text-zinc-300">
                        {template.name} ({template.startTime}–{template.endTime})
                      </td>
                      <td className="px-4 py-2.5 font-mono text-zinc-400">
                        {assignment.effectiveDate} → {assignment.endDate || "Ongoing"}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[10px] font-bold">
                          {assignment.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-400 hover:bg-rose-500/10 h-7 px-2"
                          onClick={async () => {
                            await fetch(`/api/scheduling/assignments?id=${assignment.id}`, { method: "DELETE" });
                            await loadAll();
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
