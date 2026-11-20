// Every request goes to the "wafaa" Worker unchanged (same URL, so links and sign-in cookies
// are built for alwafaa.pages.dev). Nothing is cached or stored here.
// Reading a page (GET/HEAD) is retried twice if the call itself fails, so a passing hiccup never
// shows an error page; anything that changes data (POST) is sent once and never repeated.
const proxy = {
  async fetch(request, env) {
    const safe = request.method === "GET" || request.method === "HEAD";
    let last;
    for (let i = 0; i < (safe ? 3 : 1); i++) {
      try {
        return await env.SITE.fetch(i === 0 ? request : request.clone());
      } catch (e) {
        last = e;
        console.error("proxy try", i + 1, request.method, new URL(request.url).pathname, e);
      }
    }
    return new Response("صار خلل مؤقت. حدّث الصفحة بعد ثانية.", {
      status: 502,
      headers: { "content-type": "text/plain; charset=utf-8", "x-proxy-error": String(last).slice(0, 200) },
    });
  },
};

export default proxy;
