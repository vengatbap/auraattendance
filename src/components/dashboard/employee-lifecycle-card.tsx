"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FileCheck, History, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

interface LifecycleEvent {
  id: string;
  eventType: string;
  effectiveDate: string;
  notes: string | null;
}

interface EmployeeDoc {
  id: string;
  documentType: string;
  documentNumber: string;
  title: string;
  expiryDate: string | null;
  status: string;
}

export function EmployeeLifecycleCard({ employeeId }: { employeeId: string }) {
  const [events, setEvents] = useState<LifecycleEvent[]>([]);
  const [docs, setDocs] = useState<EmployeeDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingEvent, setSavingEvent] = useState(false);
  const [savingDoc, setSavingDoc] = useState(false);

  const [eventType, setEventType] = useState("CONFIRMATION");
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().split("T")[0]);
  const [notes, setNotes] = useState("");

  const [docType, setDocType] = useState("CPR");
  const [docNumber, setDocNumber] = useState("");
  const [docTitle, setDocTitle] = useState("");
  const [docExpiry, setDocExpiry] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [evRes, docRes] = await Promise.all([
        fetch(`/api/employees/${employeeId}/lifecycle`),
        fetch(`/api/employees/${employeeId}/documents`),
      ]);
      const [evJson, docJson] = await Promise.all([
        evRes.json().catch(() => null),
        docRes.json().catch(() => null),
      ]);
      setEvents(evJson?.data || []);
      setDocs(docJson?.data || []);
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAll]);

  async function addLifecycleEvent(e: React.FormEvent) {
    e.preventDefault();
    setSavingEvent(true);
    try {
      const res = await fetch(`/api/employees/${employeeId}/lifecycle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventType, effectiveDate, notes: notes.trim() || undefined }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.message || "Failed to record event");
      toast.success("Lifecycle event recorded");
      setNotes("");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to record event");
    } finally {
      setSavingEvent(false);
    }
  }

  async function addDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!docNumber.trim() || !docTitle.trim()) {
      toast.error("Document number and title are required");
      return;
    }
    setSavingDoc(true);
    try {
      const res = await fetch(`/api/employees/${employeeId}/documents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentType: docType,
          documentNumber: docNumber.trim(),
          title: docTitle.trim(),
          expiryDate: docExpiry || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.message || "Failed to save document");
      toast.success("Document saved");
      setDocNumber("");
      setDocTitle("");
      setDocExpiry("");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save document");
    } finally {
      setSavingDoc(false);
    }
  }

  async function archiveDoc(documentId: string) {
    const res = await fetch(`/api/employees/${employeeId}/documents?documentId=${documentId}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Document archived");
      setDocs((prev) => prev.filter((d) => d.id !== documentId));
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-5xl">
      {/* Lifecycle History */}
      <Card className="bg-slate-950/40 border-slate-900 rounded-3xl">
        <CardHeader>
          <CardTitle className="text-base text-white flex items-center gap-2">
            <History className="size-4 text-blue-400" /> Employee Lifecycle History
          </CardTitle>
          <CardDescription className="text-xs text-slate-400">
            Track probation, confirmation, promotions, transfers, resignation, and rejoining with effective dates.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={addLifecycleEvent} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs text-slate-300">Event Type</Label>
                <select
                  value={eventType}
                  onChange={(e) => setEventType(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100"
                >
                  <option value="JOINING">Joining</option>
                  <option value="PROBATION_START">Probation Start</option>
                  <option value="CONFIRMATION">Confirmation</option>
                  <option value="PROMOTION">Promotion</option>
                  <option value="TRANSFER">Site / Dept Transfer</option>
                  <option value="SALARY_REVISION">Salary Revision</option>
                  <option value="RESIGNATION">Resignation</option>
                  <option value="TERMINATION">Termination</option>
                  <option value="REJOINING">Rejoining</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-slate-300">Effective Date</Label>
                <Input
                  type="date"
                  value={effectiveDate}
                  onChange={(e) => setEffectiveDate(e.target.value)}
                  className="bg-slate-950 border-slate-800 text-slate-100 h-9 text-xs"
                />
              </div>
            </div>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notes / approval reference..."
              className="bg-slate-950 border-slate-800 text-slate-100 h-9 text-xs"
            />
            <Button type="submit" disabled={savingEvent} size="sm" className="bg-blue-600 hover:bg-blue-500 text-xs">
              {savingEvent ? <Loader2 className="size-3.5 animate-spin mr-1" /> : <Plus className="size-3.5 mr-1" />}
              Record Event
            </Button>
          </form>

          <div className="space-y-2 pt-2 border-t border-slate-900 text-xs">
            {loading ? (
              <p className="text-slate-500">Loading history...</p>
            ) : events.length === 0 ? (
              <p className="text-slate-500">No lifecycle events recorded yet.</p>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between py-1.5 border-b border-slate-900/70">
                  <div>
                    <span className="font-bold text-slate-200">{ev.eventType}</span>
                    {ev.notes && <p className="text-[11px] text-slate-500">{ev.notes}</p>}
                  </div>
                  <span className="font-mono text-slate-400">{ev.effectiveDate}</span>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      {/* Document Vault */}
      <Card className="bg-slate-950/40 border-slate-900 rounded-3xl">
        <CardHeader>
          <CardTitle className="text-base text-white flex items-center gap-2">
            <FileCheck className="size-4 text-blue-400" /> Compliance Documents &amp; Expiry
          </CardTitle>
          <CardDescription className="text-xs text-slate-400">
            Track CPR, Iqama, Emirates ID, Passport, Visa, Aadhaar, PAN, and Employment Contracts.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={addDocument} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs text-slate-300">Document Type</Label>
                <select
                  value={docType}
                  onChange={(e) => setDocType(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100"
                >
                  <option value="CPR">Bahrain CPR</option>
                  <option value="IQAMA">Saudi Iqama</option>
                  <option value="EMIRATES_ID">Emirates ID</option>
                  <option value="QID">Qatar ID (QID)</option>
                  <option value="CIVIL_ID">Kuwait/Oman Civil ID</option>
                  <option value="PASSPORT">Passport</option>
                  <option value="VISA">Residency Visa</option>
                  <option value="AADHAAR">India Aadhaar</option>
                  <option value="PAN">India PAN</option>
                  <option value="UAN">EPF UAN</option>
                  <option value="CONTRACT">Employment Contract</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-slate-300">Expiry Date</Label>
                <Input
                  type="date"
                  value={docExpiry}
                  onChange={(e) => setDocExpiry(e.target.value)}
                  className="bg-slate-950 border-slate-800 text-slate-100 h-9 text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Input
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="Document title"
                className="bg-slate-950 border-slate-800 text-slate-100 h-9 text-xs"
              />
              <Input
                value={docNumber}
                onChange={(e) => setDocNumber(e.target.value)}
                placeholder="Document ID / Number"
                className="bg-slate-950 border-slate-800 text-slate-100 h-9 text-xs"
              />
            </div>
            <Button type="submit" disabled={savingDoc} size="sm" className="bg-blue-600 hover:bg-blue-500 text-xs">
              {savingDoc ? <Loader2 className="size-3.5 animate-spin mr-1" /> : <Plus className="size-3.5 mr-1" />}
              Add Document
            </Button>
          </form>

          <div className="space-y-2 pt-2 border-t border-slate-900 text-xs">
            {docs.length === 0 ? (
              <p className="text-slate-500">No documents added yet.</p>
            ) : (
              docs.map((doc) => (
                <div key={doc.id} className="flex items-center justify-between py-1.5 border-b border-slate-900/70">
                  <div>
                    <span className="font-bold text-slate-200">{doc.title}</span>{" "}
                    <span className="text-slate-500 font-mono">({doc.documentType} • {doc.documentNumber})</span>
                    <p className="text-[11px] text-slate-500">Expires: {doc.expiryDate || "No expiry"}</p>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => void archiveDoc(doc.id)} className="text-rose-400 hover:bg-rose-500/10 h-7 px-2">
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
