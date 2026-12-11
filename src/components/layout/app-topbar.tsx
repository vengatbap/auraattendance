"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Search, Shield, Building2, Globe, CheckCheck } from "lucide-react";
import { UserMenu } from "./user-menu";
import { useI18n } from "@/modules/i18n/locale-provider";
import { SUPPORTED_LOCALES, type SupportedLocale } from "@/modules/i18n/translations";

interface AppTopbarUser {
  name: string;
  email: string;
  role: string;
  isPlatformUser?: boolean;
  supportTenantId?: string | null;
}

interface NotificationItem {
  id: string;
  title: string;
  body: string;
  category: string;
  isRead: boolean;
  createdAt: string;
}

interface AppTopbarProps {
  title: string;
  subtitle?: string;
  user: AppTopbarUser;
  isSupportMode?: boolean;
}

export function AppTopbar({ title, user, isSupportMode }: AppTopbarProps) {
  const { locale, setLocale, t } = useI18n();
  const [notifOpen, setNotifOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const notifRef = useRef<HTMLDivElement>(null);
  const langRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications?limit=20");
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success && json.data) {
        setNotifications(json.data.items || []);
        setUnreadCount(json.data.unreadCount || 0);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadNotifications();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadNotifications]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (langRef.current && !langRef.current.contains(e.target as Node)) {
        setLangOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const markAllRead = async () => {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAll: true }),
    });
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
  };

  const handleExitSupport = async () => {
    navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_CACHES" });
    await fetch("/api/admin/tenants/exit", { method: "POST" });
    window.location.href = "/admin";
  };

  return (
    <div className="sticky top-0 z-40 flex flex-col">
      {/* Super Admin Support Mode Top Alert Strip */}
      {isSupportMode && (
        <div className="h-8 bg-amber-500/15 border-b border-amber-500/30 px-4 lg:px-6 flex items-center justify-between text-xs font-bold text-amber-400 backdrop-blur-md">
          <div className="flex items-center gap-2">
            <Shield className="size-3.5 animate-pulse text-amber-400" />
            <span className="uppercase tracking-wider text-[11px]">Support Mode:</span>
            <span className="text-zinc-200 font-semibold">Viewing as Tenant ({title})</span>
          </div>
          <button
            onClick={handleExitSupport}
            className="px-2.5 py-0.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer"
          >
            Exit Support Mode
          </button>
        </div>
      )}

      <header className="h-14 bg-[#0c0c0e]/95 border-b border-zinc-900/80 backdrop-blur-md flex items-center justify-between px-4 lg:px-6">
        {/* Left: Organization Context */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-900/60 border border-zinc-800/80 text-xs font-semibold text-zinc-200">
            <Building2 className="size-3.5 text-zinc-400" />
            <span className="truncate max-w-[180px] sm:max-w-[260px] font-bold">{title}</span>
          </div>
        </div>

        {/* Center: Search / Command Palette Trigger */}
        <div className="flex-1 max-w-md mx-4 hidden md:block">
          <button
            onClick={() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true }))}
            className="w-full flex items-center justify-between bg-zinc-900/80 hover:bg-zinc-800/80 border border-zinc-800/80 rounded-xl px-3.5 py-1.5 text-xs text-zinc-400 transition-colors cursor-text shadow-inner"
          >
            <div className="flex items-center gap-2">
              <Search className="size-3.5 text-zinc-500" />
              <span>Search ⌘K</span>
            </div>
            <kbd className="hidden sm:inline-flex h-5 items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-1.5 font-mono text-[10px] font-bold text-zinc-400">
              <span>⌘</span>K
            </kbd>
          </button>
        </div>

        {/* Right: Language Switcher, Notifications Inbox & User Menu */}
        <div className="flex items-center gap-2.5">
          {/* Language / RTL Switcher */}
          <div className="relative" ref={langRef}>
            <button
              onClick={() => setLangOpen((o) => !o)}
              className="h-8 px-2.5 rounded-full hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition-colors flex items-center gap-1.5 text-xs font-bold uppercase cursor-pointer"
              aria-label={t("common.language")}
              title={t("common.language")}
            >
              <Globe className="size-3.5" />
              <span>{locale}</span>
            </button>

            {langOpen && (
              <div className="absolute end-0 mt-2 w-48 bg-[#121215] border border-zinc-800 rounded-2xl shadow-2xl p-1.5 z-50">
                {SUPPORTED_LOCALES.map((item) => (
                  <button
                    key={item.code}
                    onClick={() => {
                      setLocale(item.code as SupportedLocale);
                      setLangOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
                      locale === item.code
                        ? "bg-blue-600/20 text-blue-300 font-bold"
                        : "text-zinc-300 hover:bg-zinc-800/80"
                    }`}
                  >
                    <span>{item.nativeLabel}</span>
                    <span className="text-[10px] uppercase text-zinc-500">{item.code}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Notifications Inbox */}
          <div className="relative" ref={notifRef}>
            <button
              onClick={() => {
                setNotifOpen((o) => !o);
                if (!notifOpen) void loadNotifications();
              }}
              className="size-8 rounded-full hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition-colors relative flex items-center justify-center cursor-pointer"
              aria-label={t("common.notifications")}
            >
              <Bell className="size-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -end-0.5 min-w-4 h-4 px-1 bg-blue-600 text-white text-[9px] font-black rounded-full flex items-center justify-center border border-[#0c0c0e]">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute end-0 mt-2 w-80 bg-[#121215] border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden z-50">
                <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
                  <span className="text-xs font-bold text-white">{t("common.notifications")}</span>
                  {unreadCount > 0 && (
                    <button
                      onClick={markAllRead}
                      className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCheck className="size-3.5" />
                      {t("common.markAllRead")}
                    </button>
                  )}
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-zinc-800/70">
                  {notifications.length === 0 ? (
                    <div className="p-6 text-center text-xs text-zinc-500">
                      {t("common.noNotifications")}
                    </div>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`p-3.5 text-xs space-y-1 ${n.isRead ? "opacity-70" : "bg-blue-500/5"}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-zinc-100">{n.title}</span>
                          <span className="text-[10px] uppercase text-zinc-500">{n.category}</span>
                        </div>
                        <p className="text-zinc-400 leading-relaxed">{n.body}</p>
                        <p className="text-[10px] text-zinc-600">
                          {new Date(n.createdAt).toLocaleString()}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="w-px h-5 bg-zinc-800 hidden sm:block" />

          <UserMenu user={user} />
        </div>
      </header>
    </div>
  );
}
