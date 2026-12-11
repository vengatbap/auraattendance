"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ShieldAlert, Calculator, Globe2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/modules/i18n/locale-provider";

interface JurisdictionMeta {
  code: string;
  name: string;
  region: string;
  currency: string;
  decimalPlaces: number;
  defaultTimezone: string;
  weekendDays: number[];
  standardDailyHours: number;
  ramadanDailyHours: number | null;
  overtimeDayMultiplier: number;
  overtimeHolidayMultiplier: number;
  annualLeaveMinDays: number;
  bankExportFormat: string;
  idDocumentLabel: string;
  statuteReference: string;
  states: Array<{ code: string; name: string }>;
}

interface SimulationResult {
  countryCode: string;
  regionState?: string | null;
  currency: string;
  items: Array<{
    code: string;
    label: string;
    employeeAmount: string;
    employerAmount: string;
    statuteReference: string;
  }>;
  totalEmployeeStatutoryDeduction: string;
  totalEmployerStatutoryContribution: string;
  estimatedGratuityOrEosb: string;
  legalReviewStatus: string;
  notes: string[];
}

export default function CompliancePage() {
  const { t } = useI18n();
  const [jurisdictions, setJurisdictions] = useState<JurisdictionMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [simulating, setSimulating] = useState(false);
  const [result, setResult] = useState<SimulationResult | null>(null);

  const [sim, setSim] = useState({
    countryCode: "BH",
    regionState: "TN",
    nationality: "expat" as "citizen" | "expat",
    basicSalary: "600.000",
    grossSalary: "800.000",
    yearsOfService: 4,
  });

  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/compliance");
        const json = await res.json().catch(() => null);
        setJurisdictions(json?.data || []);
      } catch {
        toast.error("Failed to load compliance rules");
      } finally {
        setLoading(false);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  async function runSimulation(e: React.FormEvent) {
    e.preventDefault();
    setSimulating(true);
    try {
      const res = await fetch("/api/compliance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          countryCode: sim.countryCode,
          regionState: sim.countryCode === "IN" ? sim.regionState : null,
          nationality: sim.nationality,
          basicSalary: sim.basicSalary,
          grossSalary: sim.grossSalary,
          yearsOfService: Number(sim.yearsOfService) || 0,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.message || "Calculation failed");
      setResult(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Simulation failed");
    } finally {
      setSimulating(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <Globe2 className="size-6 text-blue-500" />
          {t("compliance.title")}
        </h1>
        <p className="text-xs text-zinc-400 mt-1">
          Pluggable statutory calculation packs for all 6 GCC jurisdictions (BH, SA, AE, QA, KW, OM) and 5 South Indian states (TN, KL, KA, AP, TS).
        </p>
      </div>

      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200 flex items-start gap-3">
        <ShieldAlert className="size-4 text-amber-400 shrink-0 mt-0.5" />
        <div>
          <p className="font-bold">External Legal Counsel Sign-Off Notice</p>
          <p className="mt-0.5 text-amber-200/80">{t("compliance.legalNotice")}</p>
        </div>
      </div>

      {/* Statutory & EOSB Simulator */}
      <Card className="bg-[#121214] border-zinc-800 rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base text-white flex items-center gap-2">
            <Calculator className="size-4 text-blue-400" />
            Statutory Deduction &amp; EOSB / Gratuity Simulator
          </CardTitle>
          <CardDescription className="text-xs text-zinc-400">
            Test SIO, GOSI, GPSSA, PIFSS, SPF, EPF, ESIC, State Professional Tax, and End-of-Service Gratuity using exact BigInt currency math.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <form onSubmit={runSimulation} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
            <div className="space-y-1">
              <Label className="text-xs text-zinc-300">Jurisdiction</Label>
              <select
                value={sim.countryCode}
                onChange={(e) => {
                  const code = e.target.value;
                  setSim({
                    ...sim,
                    countryCode: code,
                    basicSalary: code === "IN" ? "25000.00" : ["BH", "KW", "OM"].includes(code) ? "600.000" : "5000.00",
                    grossSalary: code === "IN" ? "35000.00" : ["BH", "KW", "OM"].includes(code) ? "800.000" : "6500.00",
                  });
                }}
                className="w-full h-9 px-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
              >
                <option value="BH">Bahrain (BHD)</option>
                <option value="SA">Saudi Arabia (SAR)</option>
                <option value="AE">UAE (AED)</option>
                <option value="QA">Qatar (QAR)</option>
                <option value="KW">Kuwait (KWD)</option>
                <option value="OM">Oman (OMR)</option>
                <option value="IN">India (INR)</option>
              </select>
            </div>

            {sim.countryCode === "IN" ? (
              <div className="space-y-1">
                <Label className="text-xs text-zinc-300">South India State</Label>
                <select
                  value={sim.regionState}
                  onChange={(e) => setSim({ ...sim, regionState: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
                >
                  <option value="TN">Tamil Nadu</option>
                  <option value="KL">Kerala</option>
                  <option value="KA">Karnataka</option>
                  <option value="AP">Andhra Pradesh</option>
                  <option value="TS">Telangana</option>
                </select>
              </div>
            ) : (
              <div className="space-y-1">
                <Label className="text-xs text-zinc-300">Nationality</Label>
                <select
                  value={sim.nationality}
                  onChange={(e) => setSim({ ...sim, nationality: e.target.value as "citizen" | "expat" })}
                  className="w-full h-9 px-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
                >
                  <option value="expat">Expatriate</option>
                  <option value="citizen">National / Citizen</option>
                </select>
              </div>
            )}

            <div className="space-y-1">
              <Label className="text-xs text-zinc-300">Basic Salary</Label>
              <Input
                value={sim.basicSalary}
                onChange={(e) => setSim({ ...sim, basicSalary: e.target.value })}
                className="bg-zinc-950 border-zinc-800 text-xs text-zinc-100 h-9 font-mono"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs text-zinc-300">Gross Salary</Label>
              <Input
                value={sim.grossSalary}
                onChange={(e) => setSim({ ...sim, grossSalary: e.target.value })}
                className="bg-zinc-950 border-zinc-800 text-xs text-zinc-100 h-9 font-mono"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs text-zinc-300">Years of Service</Label>
              <Input
                type="number"
                step="0.5"
                value={sim.yearsOfService}
                onChange={(e) => setSim({ ...sim, yearsOfService: parseFloat(e.target.value) || 0 })}
                className="bg-zinc-950 border-zinc-800 text-xs text-zinc-100 h-9"
              />
            </div>

            <Button type="submit" disabled={simulating} className="bg-blue-600 hover:bg-blue-500 h-9 text-xs font-bold">
              {simulating && <Loader2 className="size-3.5 animate-spin mr-1" />}
              Calculate
            </Button>
          </form>

          {result && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <p className="text-zinc-500">Employee Statutory Deduction</p>
                  <p className="text-lg font-black text-rose-400 font-mono">
                    {result.currency} {result.totalEmployeeStatutoryDeduction}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Employer Statutory Contribution</p>
                  <p className="text-lg font-black text-blue-400 font-mono">
                    {result.currency} {result.totalEmployerStatutoryContribution}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Estimated EOSB / Gratuity</p>
                  <p className="text-lg font-black text-emerald-400 font-mono">
                    {result.currency} {result.estimatedGratuityOrEosb}
                  </p>
                </div>
              </div>

              <div className="divide-y divide-zinc-800/70 border-t border-zinc-800 pt-2">
                {result.items.map((item) => (
                  <div key={item.code} className="py-2 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-bold text-white">{item.label}</p>
                      <p className="text-[11px] text-zinc-500">{item.statuteReference}</p>
                    </div>
                    <div className="text-right font-mono">
                      <p className="text-rose-300">Emp: {result.currency} {item.employeeAmount}</p>
                      <p className="text-blue-300">Er: {result.currency} {item.employerAmount}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Supported Jurisdictions Table */}
      <div className="bg-[#121214] border border-zinc-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-800">
          <h2 className="text-sm font-bold text-white">Installed Regional Jurisdiction Packs ({jurisdictions.length})</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-zinc-900/60 text-zinc-400 uppercase border-b border-zinc-800">
              <tr>
                <th className="px-4 py-3">Country</th>
                <th className="px-4 py-3">Currency</th>
                <th className="px-4 py-3">OT Multipliers</th>
                <th className="px-4 py-3">Ramadan Cap</th>
                <th className="px-4 py-3">Bank Export</th>
                <th className="px-4 py-3">ID Format</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-zinc-500">Loading compliance packs...</td>
                </tr>
              ) : (
                jurisdictions.map((j) => (
                  <tr key={j.code}>
                    <td className="px-4 py-3 text-white font-semibold">{j.name} ({j.code})</td>
                    <td className="px-4 py-3 font-mono text-emerald-400">{j.currency} ({j.decimalPlaces} dec)</td>
                    <td className="px-4 py-3 text-zinc-300">{j.overtimeDayMultiplier}x / {j.overtimeHolidayMultiplier}x Hol</td>
                    <td className="px-4 py-3 text-zinc-300">{j.ramadanDailyHours ? `${j.ramadanDailyHours}h/day` : "N/A"}</td>
                    <td className="px-4 py-3 font-mono text-blue-400">{j.bankExportFormat}</td>
                    <td className="px-4 py-3 text-zinc-400">{j.idDocumentLabel}</td>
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
