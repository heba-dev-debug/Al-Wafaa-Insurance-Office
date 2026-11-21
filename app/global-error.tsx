"use client";

import { IBM_Plex_Sans_Arabic } from "next/font/google";
import { ErrorDetails } from "@/components/ErrorDetails";
import "./globals.css";

// Replaces the root layout when the layout itself fails, so it brings its own html, font and styles.
const plexArabic = IBM_Plex_Sans_Arabic({
  variable: "--font-plex-arabic",
  subsets: ["arabic", "latin"],
  weight: ["400", "600"],
});

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="ar" dir="rtl" className={`${plexArabic.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <title>صار خطأ · مكتب الوفاء</title>
        <main className="flex flex-1 items-center justify-center px-4 py-16">
          <div className="flex w-full max-w-md flex-col items-center gap-4 text-center">
            <h1 className="text-xl font-semibold text-heading">النظام ما فتح</h1>
            <p className="text-muted">صار خطأ وإحنا بنفتح النظام. ممكن يزبط من المحاولة الثانية.</p>
            <ErrorDetails error={error} />
            <button
              type="button"
              onClick={() => retry()}
              className="mt-2 min-h-control rounded-control bg-brand px-[18px] font-medium text-on-brand hover:bg-brand-hover"
            >
              محاولة ثانية
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
