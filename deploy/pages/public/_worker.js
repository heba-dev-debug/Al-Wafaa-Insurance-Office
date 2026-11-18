// Every request goes to the "wafaa" Worker unchanged (same URL, so links and sign-in cookies
// are built for alwafaa.pages.dev). Nothing is cached or stored here. If the call itself fails,
// the reason is shown instead of Cloudflare's bare 1101 page.
export default {
  async fetch(request, env) {
    try {
      return await env.SITE.fetch(request);
    } catch (e) {
      console.error("proxy", e);
      return new Response(`proxy: ${e && e.stack ? e.stack : e}`, { status: 502, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
  },
};
