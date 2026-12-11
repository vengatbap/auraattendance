import type { Metadata } from "next";
import { cookies } from "next/headers";
import "./globals.css";

import { Toaster } from "@/components/ui/sonner";
import { PwaRegister } from "@/components/pwa-register";
import { LocaleProvider } from "@/modules/i18n/locale-provider";
import { getLocaleDirection, isSupportedLocale, type SupportedLocale } from "@/modules/i18n/translations";

export const metadata: Metadata = {
  title: "Aura - Attendance System",
  description: "Modern Face Recognition Attendance Management",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cookieStore = await cookies();
  const rawLocale = cookieStore.get("aura_locale")?.value;
  const initialLocale: SupportedLocale = isSupportedLocale(rawLocale) ? rawLocale : "en";
  const dir = getLocaleDirection(initialLocale);

  return (
    <html lang={initialLocale} dir={dir} className="font-sans dark">
      <body className="bg-slate-950 text-slate-50 antialiased">
        <LocaleProvider initialLocale={initialLocale}>
          <PwaRegister />
          {children}
          <Toaster theme="dark" position={dir === "rtl" ? "top-left" : "top-right"} />
        </LocaleProvider>
      </body>
    </html>
  );
}
