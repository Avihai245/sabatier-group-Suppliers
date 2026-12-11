import type { Metadata } from "next";
import { cookies } from "next/headers";
import "./globals.css";
import { I18nProvider } from "@/i18n/client";
import { ToastProvider } from "@/components/ui/client";

export const metadata: Metadata = {
  title: "Payrail · ניהול ספקים ותשלומים",
  description: "Vendor, contract & payment operations · Sabatier Group",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const c = await cookies();
  const locale = c.get("lang")?.value === "en" ? "en" : "he";
  const theme = c.get("theme")?.value === "light" ? "light" : "dark";
  return (
    <html lang={locale} dir={locale === "en" ? "ltr" : "rtl"} data-theme={theme} suppressHydrationWarning>
      <body className="grain min-h-screen">
        <I18nProvider locale={locale}>
          <ToastProvider>{children}</ToastProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
