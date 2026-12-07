import type { Metadata } from "next";
import "./globals.css";

import { Toaster } from "@/components/ui/sonner";
import { PwaRegister } from "@/components/pwa-register";

export const metadata: Metadata = {
  title: "Aura - Attendance System",
  description: "Modern Face Recognition Attendance Management",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="font-sans dark">
      <body className="bg-slate-950 text-slate-50 antialiased">
        <PwaRegister />
        {children}
        <Toaster theme="dark" position="top-right" />
      </body>
    </html>
  );
}
