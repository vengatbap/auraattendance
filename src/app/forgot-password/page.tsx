"use client";

import { useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowLeft, Mail, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.message || json?.error || "Unable to process password reset request");
      }
      setSubmitted(true);
      toast.success("If an account matches this email, a reset link has been sent.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send reset link");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <Card className="w-full max-w-md bg-slate-900 border-slate-800 rounded-3xl">
        <CardHeader>
          <CardTitle className="text-xl text-white flex items-center gap-2">
            <Mail className="size-5 text-blue-500" />
            Forgot Password
          </CardTitle>
          <CardDescription className="text-slate-400">
            Enter your work email and we&apos;ll send you a secure one-time password reset link.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {submitted ? (
            <div className="space-y-4 text-center py-4">
              <CheckCircle2 className="size-10 text-emerald-400 mx-auto" />
              <p className="text-sm text-slate-200 font-semibold">Check your email inbox</p>
              <p className="text-xs text-slate-400">
                If an active account exists for <span className="text-white font-mono">{email}</span>, a password reset link expiring in 60 minutes has been dispatched.
              </p>
              <Link href="/login">
                <Button variant="outline" className="w-full border-slate-700 text-slate-200">
                  Back to Sign In
                </Button>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email" className="text-slate-300">Work Email</Label>
                <Input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="bg-slate-950 border-slate-800 text-slate-100"
                />
              </div>
              <Button type="submit" disabled={submitting} className="w-full bg-blue-600 hover:bg-blue-500">
                {submitting && <Loader2 className="size-4 mr-2 animate-spin" />}
                Send Reset Link
              </Button>
              <div className="text-center pt-2">
                <Link href="/login" className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1">
                  <ArrowLeft className="size-3" /> Return to Login
                </Link>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
