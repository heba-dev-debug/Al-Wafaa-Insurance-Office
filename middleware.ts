import type { NextRequest } from "next/server";

import { updateSession } from "@/lib/supabase/middleware";

// middleware.ts (Edge), not proxy.ts: OpenNext doesn't support proxy.ts yet (D-08).
// The "deprecated" warning at build time is expected.

export async function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Everything except Next.js files, the favicon and images.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
