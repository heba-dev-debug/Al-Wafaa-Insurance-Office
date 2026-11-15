import type { NextConfig } from "next";

// Security headers on every page (10.3). The pages hold customers' data and money, so: never
// inside another site's frame, no guessing file types, HTTPS only, the address (and any token
// in it) never sent to other sites, and no camera, microphone or location by default.
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // No Cache Components: on Cloudflare Workers they hang every page (the runtime's setTimeout,
  // 11.0), and nothing here uses "use cache". Pages render per request.
  experimental: {
    // Attachments go through a server action (5.7): files up to 10 MB (D-30), plus the form's overhead.
    serverActions: { bodySizeLimit: "11mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
