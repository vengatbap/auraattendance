"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UserPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";

function AcceptInvitationForm() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") || "";

  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) {
      toast.error("Invalid invitation link.");
      return;
    }
    if (name.trim().length < 2 || password.length < 8) {
      toast.error("Enter your full name and a password of at least 8 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/accept-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, name: name.trim(), password }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || json?.error || "Failed to accept invitation");
      }
      toast.success("Account activated! Redirecting to your workspace...");
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to accept invitation");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="w-full max-w-md bg-slate-900 border-slate-800 rounded-3xl">
      <CardHeader>
        <CardTitle className="text-xl text-white flex items-center gap-2">
          <UserPlus className="size-5 text-blue-500" />
          Accept Workspace Invitation
        </CardTitle>
        <CardDescription className="text-slate-400">
          Complete your profile and choose a password to join your organization.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!token ? (
          <div className="space-y-4 text-center py-4">
            <p className="text-sm text-rose-400">Missing invitation token in URL.</p>
            <Link href="/login">
              <Button variant="outline" className="border-slate-700 text-slate-200">
                Go to Login
              </Button>
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="full-name" className="text-slate-300">Full Name</Label>
              <Input
                id="full-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Fatima Al-Mansoor"
                className="bg-slate-950 border-slate-800 text-slate-100"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-password" className="text-slate-300">Password</Label>
              <Input
                id="invite-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="bg-slate-950 border-slate-800 text-slate-100"
              />
            </div>
            <Button type="submit" disabled={submitting} className="w-full bg-blue-600 hover:bg-blue-500">
              {submitting && <Loader2 className="size-4 mr-2 animate-spin" />}
              Activate Account
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

export default function AcceptInvitationPage() {
  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <Suspense fallback={<div className="text-slate-400 text-sm">Loading...</div>}>
        <AcceptInvitationForm />
      </Suspense>
    </div>
  );
}
