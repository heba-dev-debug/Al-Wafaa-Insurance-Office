import type { MetadataRoute } from "next";

// The site as an app on staff phones (D-48): its name, icon and first page. The icons are made by
// scripts/make-icons.mjs from the logo mark.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "مكتب الوفاء للتأمين",
    short_name: "الوفاء",
    description: "نظام إدارة مكتب الوفاء للتأمين",
    lang: "ar",
    dir: "rtl",
    start_url: "/today",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#a8823a",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
