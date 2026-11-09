// OpenNext for Cloudflare Workers (D-04, task 0.8). Defaults: pages are rendered per request
// (the staff screens are all behind sign-in), so no shared cache is set up here.
import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig();
