// OpenNext for Cloudflare Workers (D-04, task 0.8). The staff screens are rendered per request.
// The few pages built ahead of time (the home page "/") are read back from the Worker's static
// assets: without this, opening them by an in-app link (an RSC request) answered 500
// "Internal Server Error" (18/11/2026). The site never revalidates, which is what this cache is for.
import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
});
