import type { Metadata, Viewport } from "next";
import { Readex_Pro } from "next/font/google";
import "./globals.css";

// Readex Pro (21/11/2026): clear Arabic with steady numbers, for screens full of amounts and dates.
const readex = Readex_Pro({
  variable: "--font-readex",
  subsets: ["arabic", "latin"],
});

export const metadata: Metadata = {
  title: "مكتب الوفاء للتأمين",
  description: "نظام إدارة مكتب الوفاء للتأمين",
  // On the iPhone home screen (D-48): opens like an app, with the office's name.
  appleWebApp: { capable: true, title: "الوفاء", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#a8823a" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ar" dir="rtl" className={`${readex.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
