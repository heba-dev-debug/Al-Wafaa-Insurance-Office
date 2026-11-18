// Every request goes to the "wafaa" Worker unchanged (same URL, so links and sign-in cookies
// are built for alwafaa.pages.dev). Nothing is cached or stored here.
export default {
  fetch(request, env) {
    return env.SITE.fetch(request);
  },
};
