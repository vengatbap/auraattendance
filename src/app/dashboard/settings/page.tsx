"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}

function Switch({ checked, onCheckedChange, disabled }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 focus:ring-offset-slate-950 ${
        checked ? "bg-blue-600" : "bg-slate-800"
      } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

import { Save, Loader, Key, Mail, ShieldAlert, Phone, Trash2, Plus } from "lucide-react";
import { toast } from "sonner";

interface KioskDeviceItem {
  id: string;
  name: string;
  siteId: string | null;
  keyPrefix: string;
  status: string;
  lastUsedAt: string | null;
  createdAt: string;
}

interface SiteOption {
  id: string;
  name: string;
}

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [kioskDevices, setKioskDevices] = useState<KioskDeviceItem[]>([]);
  const [sites, setSites] = useState<SiteOption[]>([]);
  const [newKioskName, setNewKioskName] = useState("");
  const [newKioskSiteId, setNewKioskSiteId] = useState("");
  const [provisioningKiosk, setProvisioningKiosk] = useState(false);
  const [issuedKioskKey, setIssuedKioskKey] = useState<string | null>(null);

  const [settings, setSettings] = useState({
    name: "",
    companyName: "",
    timezone: "UTC",
    supportEmail: "",
    allowMultiplePunches: true,
    minimumPunchGapMinutes: 30,
    autoCheckout: false,
    autoCheckoutTime: "23:59",
    gracePeriodMinutes: 15,
    lateAfterTime: "09:15",
    faceMatchThreshold: 0.55,
    attendanceFaceEnabled: true,
    attendancePinFallbackEnabled: true,
    whatsappEnabled: false,
    smsEnabled: false,
    smtpHost: "",
    smtpPort: 587,
    smtpUser: "",
    smtpPass: "",
    smtpFromEmail: "",
  });

  async function loadSettings() {
    setLoading(true);
    setLoadError(null);
    try {
      const [settingsRes, devicesRes, sitesRes] = await Promise.all([
        fetch("/api/settings"),
        fetch("/api/kiosk/devices"),
        fetch("/api/sites"),
      ]);
      if (!settingsRes.ok) {
        const errBody = await settingsRes.json().catch(() => null);
        throw new Error(errBody?.message || errBody?.error || "Failed to load settings");
      }
      const result = await settingsRes.json();
      if (result.success && result.data) {
        const org = result.data;
        setSettings({
          name: org.name || "",
          companyName: org.companyName || "",
          timezone: org.timezone || "UTC",
          supportEmail: org.supportEmail || "",
          allowMultiplePunches: org.allowMultiplePunches ?? true,
          minimumPunchGapMinutes: org.minimumPunchGapMinutes ?? 30,
          autoCheckout: org.autoCheckout ?? false,
          autoCheckoutTime: org.autoCheckoutTime || "23:59",
          gracePeriodMinutes: org.gracePeriodMinutes ?? 15,
          lateAfterTime: org.lateAfterTime || "09:15",
          faceMatchThreshold: org.faceMatchThreshold ?? 0.55,
          attendanceFaceEnabled: org.attendanceFaceEnabled ?? true,
          attendancePinFallbackEnabled: org.attendancePinFallbackEnabled ?? true,
          whatsappEnabled: org.whatsappEnabled ?? false,
          smsEnabled: org.smsEnabled ?? false,
          smtpHost: org.smtpSettings?.host || "",
          smtpPort: org.smtpSettings?.port || 587,
          smtpUser: org.smtpSettings?.user || "",
          smtpPass: org.smtpSettings?.pass || "",
          smtpFromEmail: org.smtpSettings?.fromEmail || "",
        });
      }
      if (devicesRes.ok) {
        const devJson = await devicesRes.json();
        setKioskDevices(devJson.data || []);
      }
      if (sitesRes.ok) {
        const siteJson = await sitesRes.json();
        setSites(siteJson.data || []);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load settings";
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadSettings();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  async function handleSave() {
    if (loadError) {
      toast.error("Cannot save while settings failed to load. Please retry first.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: settings.name,
        companyName: settings.companyName,
        timezone: settings.timezone,
        supportEmail: settings.supportEmail || null,
        allowMultiplePunches: settings.allowMultiplePunches,
        minimumPunchGapMinutes: settings.minimumPunchGapMinutes,
        autoCheckout: settings.autoCheckout,
        autoCheckoutTime: settings.autoCheckoutTime,
        gracePeriodMinutes: settings.gracePeriodMinutes,
        lateAfterTime: settings.lateAfterTime,
        faceMatchThreshold: settings.faceMatchThreshold,
        attendanceFaceEnabled: settings.attendanceFaceEnabled,
        attendancePinFallbackEnabled: settings.attendancePinFallbackEnabled,
        whatsappEnabled: settings.whatsappEnabled,
        smsEnabled: settings.smsEnabled,
        smtpSettings: settings.smtpHost
          ? {
              host: settings.smtpHost,
              port: settings.smtpPort,
              user: settings.smtpUser,
              pass: settings.smtpPass,
              fromEmail: settings.smtpFromEmail,
            }
          : null,
      };

      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const result = await res.json();
      if (!res.ok || !result.success) {
        throw new Error(result.message || result.error || "Failed to save settings");
      }

      toast.success("Settings updated successfully");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  async function handleProvisionKiosk() {
    const trimmed = newKioskName.trim();
    if (trimmed.length < 2) {
      toast.error("Enter a terminal name (at least 2 characters)");
      return;
    }
    setProvisioningKiosk(true);
    setIssuedKioskKey(null);
    try {
      const res = await fetch("/api/kiosk/devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmed,
          siteId: newKioskSiteId || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || json.error || "Failed to provision kiosk terminal");
      }
      setIssuedKioskKey(json.data.apiKey);
      setNewKioskName("");
      setNewKioskSiteId("");
      toast.success("Kiosk device key provisioned!");
      const listRes = await fetch("/api/kiosk/devices");
      if (listRes.ok) {
        const devJson = await listRes.json();
        setKioskDevices(devJson.data || []);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to provision kiosk terminal");
    } finally {
      setProvisioningKiosk(false);
    }
  }

  async function handleRevokeKiosk(id: string) {
    if (!confirm("Revoke this kiosk terminal key? The tablet will be unable to sync or punch.")) return;
    try {
      const res = await fetch(`/api/kiosk/devices?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Failed to revoke kiosk terminal");
      }
      toast.success("Kiosk terminal revoked");
      setKioskDevices((prev) => prev.map((d) => (d.id === id ? { ...d, status: "revoked" } : d)));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to revoke kiosk terminal");
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader className="w-8 h-8 animate-spin text-blue-500" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold">Settings</h1>
          <p className="text-slate-400 mt-2">Manage workspace preferences, alerts configurations, and API keys</p>
        </div>
        <Button onClick={handleSave} disabled={saving || Boolean(loadError)} className="bg-blue-600 hover:bg-blue-700 h-11 px-5 rounded-2xl font-bold">
          {saving ? <Loader className="size-4 animate-spin mr-2" /> : <Save className="size-4 mr-2" />}
          Save Configuration
        </Button>
      </div>

      {loadError && (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-300 flex items-center justify-between gap-4">
          <span>Unable to load organization settings: {loadError}. Saving is disabled to prevent overwriting your configuration.</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void loadSettings()}
            className="border-red-500/40 bg-transparent text-red-200 hover:bg-red-500/20"
          >
            Retry
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Side forms */}
        <div className="lg:col-span-2 space-y-6">
          {/* General Company Configuration */}
          <Card className="bg-slate-950/40 border-slate-900 rounded-3xl shadow-xl">
            <CardHeader>
              <CardTitle className="text-base font-bold">Organization Profiles</CardTitle>
              <CardDescription className="text-slate-500 text-xs">Primary naming and timezone defaults.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-slate-300 text-xs font-semibold">Organization Slug Name *</Label>
                  <Input
                    value={settings.name}
                    onChange={(e) => setSettings({ ...settings, name: e.target.value })}
                    className="bg-slate-950 border-slate-900 text-slate-100 placeholder:text-slate-700"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-slate-300 text-xs font-semibold">Corporate Company Name</Label>
                  <Input
                    value={settings.companyName}
                    onChange={(e) => setSettings({ ...settings, companyName: e.target.value })}
                    placeholder="e.g. Aura Corp"
                    className="bg-slate-950 border-slate-900 text-slate-100 placeholder:text-slate-700"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-slate-300 text-xs font-semibold">Timezone</Label>
                  <Input
                    value={settings.timezone}
                    onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
                    placeholder="UTC"
                    className="bg-slate-950 border-slate-900 text-slate-100 font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-slate-300 text-xs font-semibold">Support Contact Email</Label>
                  <Input
                    type="email"
                    value={settings.supportEmail}
                    onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })}
                    placeholder="support@company.com"
                    className="bg-slate-950 border-slate-900 text-slate-100"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Punching Rules & Limits */}
          <Card className="bg-slate-950/40 border-slate-900 rounded-3xl shadow-xl">
            <CardHeader>
              <CardTitle className="text-base font-bold">Attendance Verification Rules</CardTitle>
              <CardDescription className="text-slate-500 text-xs">Biometrics thresholds and punch grace limit criteria.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-slate-300 text-xs font-semibold">Shift Starts Late After *</Label>
                  <Input
                    type="time"
                    value={settings.lateAfterTime}
                    onChange={(e) => setSettings({ ...settings, lateAfterTime: e.target.value })}
                    className="bg-slate-950 border-slate-900 text-slate-100 font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-slate-300 text-xs font-semibold">Grace Period Duration (minutes)</Label>
                  <Input
                    type="number"
                    value={settings.gracePeriodMinutes}
                    onChange={(e) => setSettings({ ...settings, gracePeriodMinutes: parseInt(e.target.value) || 0 })}
                    className="bg-slate-950 border-slate-900 text-slate-100"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-slate-300 text-xs font-semibold">Minimum Punch Gap (minutes)</Label>
                  <Input
                    type="number"
                    value={settings.minimumPunchGapMinutes}
                    onChange={(e) => setSettings({ ...settings, minimumPunchGapMinutes: parseInt(e.target.value) || 0 })}
                    className="bg-slate-950 border-slate-900 text-slate-100"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-slate-300 text-xs font-semibold">Face Euclidean Distance Threshold (0.30 – 0.65)</Label>
                  <Input
                    type="number"
                    min="0.30"
                    max="0.65"
                    step="0.01"
                    value={settings.faceMatchThreshold}
                    onChange={(e) => setSettings({ ...settings, faceMatchThreshold: parseFloat(e.target.value) || 0.55 })}
                    className="bg-slate-950 border-slate-900 text-slate-100"
                  />
                  <p className="text-[10px] text-slate-500">Lower = stricter matching (recommended: 0.50–0.55).</p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-900 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <Label className="text-xs font-bold text-slate-200">Face Biometric Attendance</Label>
                    <p className="text-[10px] text-slate-500 mt-1">Require/allow face recognition verification on attendance terminals.</p>
                  </div>
                  <Switch
                    checked={settings.attendanceFaceEnabled}
                    onCheckedChange={(checked: boolean) => setSettings({ ...settings, attendanceFaceEnabled: checked })}
                  />
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-900">
                  <div>
                    <Label className="text-xs font-bold text-slate-200">Employee PIN Fallback</Label>
                    <p className="text-[10px] text-slate-500 mt-1">Allow enrolled employees to punch using Employee Code + PIN when camera fails.</p>
                  </div>
                  <Switch
                    checked={settings.attendancePinFallbackEnabled}
                    onCheckedChange={(checked: boolean) => setSettings({ ...settings, attendancePinFallbackEnabled: checked })}
                  />
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-900">
                  <div>
                    <Label className="text-xs font-bold text-slate-200">Allow Multiple Punches Daily</Label>
                    <p className="text-[10px] text-slate-500 mt-1">If enabled, secondary punches update check-out times instead of failing.</p>
                  </div>
                  <Switch
                    checked={settings.allowMultiplePunches}
                    onCheckedChange={(checked: boolean) => setSettings({ ...settings, allowMultiplePunches: checked })}
                  />
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-900">
                  <div>
                    <Label className="text-xs font-bold text-slate-200">Lazy Auto-Checkout</Label>
                    <p className="text-[10px] text-slate-500 mt-1">Automatically close missing checkouts at target clock hours.</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Input
                      type="time"
                      value={settings.autoCheckoutTime}
                      disabled={!settings.autoCheckout}
                      onChange={(e) => setSettings({ ...settings, autoCheckoutTime: e.target.value })}
                      className="bg-slate-950 border-slate-900 text-slate-100 font-mono w-28 text-center h-9"
                    />
                    <Switch
                      checked={settings.autoCheckout}
                      onCheckedChange={(checked: boolean) => setSettings({ ...settings, autoCheckout: checked })}
                    />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Email Gateway Settings */}
          <Card className="bg-slate-950/40 border-slate-900 rounded-3xl shadow-xl">
            <CardHeader>
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <Mail className="size-4.5 text-blue-500" />
                SMTP Mail Gateway
              </CardTitle>
              <CardDescription className="text-slate-500 text-xs">Manage verification invitations deliveries.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2 space-y-2">
                  <Label className="text-slate-300 text-xs font-semibold">SMTP Host Server</Label>
                  <Input
                    value={settings.smtpHost}
                    onChange={(e) => setSettings({ ...settings, smtpHost: e.target.value })}
                    placeholder="smtp.mailgun.org"
                    className="bg-slate-950 border-slate-900 text-slate-100 font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-slate-300 text-xs font-semibold">Port</Label>
                  <Input
                    type="number"
                    value={settings.smtpPort}
                    onChange={(e) => setSettings({ ...settings, smtpPort: parseInt(e.target.value) || 587 })}
                    className="bg-slate-950 border-slate-900 text-slate-100"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-slate-300 text-xs font-semibold">SMTP Username</Label>
                  <Input
                    value={settings.smtpUser}
                    onChange={(e) => setSettings({ ...settings, smtpUser: e.target.value })}
                    className="bg-slate-950 border-slate-900 text-slate-100"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-slate-300 text-xs font-semibold">SMTP Password</Label>
                  <Input
                    type="password"
                    value={settings.smtpPass}
                    onChange={(e) => setSettings({ ...settings, smtpPass: e.target.value })}
                    className="bg-slate-950 border-slate-900 text-slate-100"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-slate-300 text-xs font-semibold">Sender From Email Address</Label>
                <Input
                  type="email"
                  value={settings.smtpFromEmail}
                  onChange={(e) => setSettings({ ...settings, smtpFromEmail: e.target.value })}
                  placeholder="no-reply@aura-attendance.com"
                  className="bg-slate-950 border-slate-900 text-slate-100"
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Side Cards */}
        <div className="space-y-6">
          {/* Notifications Alerts Gateways */}
          <Card className="bg-slate-950/40 border-slate-900 rounded-3xl shadow-xl">
            <CardHeader>
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <Phone className="size-4.5 text-blue-500" />
                Alerts Notifications Gateways
              </CardTitle>
              <CardDescription className="text-slate-500 text-xs">Future roadmap configurations.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <Label className="text-xs font-bold text-slate-200">WhatsApp Dispatcher</Label>
                  <p className="text-[9px] text-slate-500 mt-1">Alert staff on check-in success.</p>
                </div>
                <Switch
                  checked={settings.whatsappEnabled}
                  onCheckedChange={(checked: boolean) => setSettings({ ...settings, whatsappEnabled: checked })}
                />
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-900">
                <div>
                  <Label className="text-xs font-bold text-slate-200">SMS Gateway alerts</Label>
                  <p className="text-[9px] text-slate-500 mt-1">Twilio fallback notifications.</p>
                </div>
                <Switch
                  checked={settings.smsEnabled}
                  onCheckedChange={(checked: boolean) => setSettings({ ...settings, smsEnabled: checked })}
                />
              </div>
            </CardContent>
          </Card>

          {/* Kiosk Terminal Provisioning */}
          <Card className="bg-slate-950/40 border-slate-900 rounded-3xl shadow-xl">
            <CardHeader>
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <Key className="size-4.5 text-blue-500" />
                Kiosk Terminal Keys
              </CardTitle>
              <CardDescription className="text-slate-500 text-xs">
                Provision revocable per-tenant keys to authenticate attendance kiosks.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Input
                  value={newKioskName}
                  onChange={(e) => setNewKioskName(e.target.value)}
                  placeholder="Terminal name (e.g. Lobby iPad)"
                  className="bg-slate-950 border-slate-900 text-slate-100 text-xs"
                />
                <select
                  value={newKioskSiteId}
                  onChange={(e) => setNewKioskSiteId(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-slate-950 border border-slate-900 text-slate-300 text-xs"
                >
                  <option value="">All Organization Sites</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      Lock to site: {s.name}
                    </option>
                  ))}
                </select>
                <Button
                  onClick={handleProvisionKiosk}
                  disabled={provisioningKiosk}
                  variant="outline"
                  className="w-full border-slate-800 hover:bg-slate-900/50 h-9 rounded-xl text-xs font-semibold"
                >
                  {provisioningKiosk ? (
                    <Loader className="size-3.5 animate-spin mr-1.5" />
                  ) : (
                    <Plus className="size-3.5 mr-1.5" />
                  )}
                  Provision Kiosk Key
                </Button>
              </div>

              {issuedKioskKey && (
                <div className="space-y-2">
                  <Label className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">
                    One-Time Kiosk Provisioning Key
                  </Label>
                  <div className="p-3 bg-slate-950 border border-emerald-500/30 rounded-2xl break-all font-mono text-xs text-emerald-300 font-bold select-all">
                    {issuedKioskKey}
                  </div>
                  <p className="text-[10px] text-amber-400 flex items-center gap-1">
                    <ShieldAlert className="size-3 shrink-0" />
                    Copy now and enter on the Kiosk terminal. It cannot be shown again.
                  </p>
                </div>
              )}

              <div className="space-y-2 pt-2 border-t border-slate-900">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Registered Terminals ({kioskDevices.filter((d) => d.status === "active").length} active)
                </p>
                {kioskDevices.length === 0 ? (
                  <p className="text-slate-500 text-xs">No kiosk terminals provisioned yet.</p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {kioskDevices.map((device) => (
                      <div
                        key={device.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-900 bg-slate-950/60 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-200 truncate">{device.name}</p>
                          <p className="text-[10px] font-mono text-slate-500">
                            {device.keyPrefix}... • {device.status}
                          </p>
                        </div>
                        {device.status === "active" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleRevokeKiosk(device.id)}
                            className="h-7 px-2 text-red-400 hover:bg-red-500/10 hover:text-red-300"
                            title="Revoke terminal key"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
