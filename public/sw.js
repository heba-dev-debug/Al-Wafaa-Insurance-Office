// The app's service worker (D-48): shows the office's notifications and opens the right page
// when one is tapped. It stores nothing and doesn't touch pages or data (no offline copy of
// customers' data on the phone).

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let msg = { title: "مكتب الوفاء", body: "في شغل جديد", url: "/notifications" };
  try {
    if (event.data) msg = { ...msg, ...event.data.json() };
  } catch {
    // A message that isn't JSON: the default text.
  }
  event.waitUntil(
    self.registration.showNotification(msg.title, {
      body: msg.body,
      dir: "rtl",
      lang: "ar",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: msg.tag || "wafaa",
      renotify: true,
      data: { url: msg.url || "/today" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = (event.notification.data && event.notification.data.url) || "/today";
  // Only this site's own pages.
  const url = new URL(path.startsWith("/") ? path : "/today", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const c of all) {
        if (new URL(c.url).origin === self.location.origin) {
          await c.focus();
          return c.navigate(url);
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});
