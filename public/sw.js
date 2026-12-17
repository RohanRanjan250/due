// Due service worker: shows push notifications and opens the app when one is tapped.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Due", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Due", {
      body: data.body || "",
      tag: data.tag,
      icon: "/icons/due-192.png",
      badge: "/icons/due-badge-96.png",
      silent: !!data.silent, // quiet hours (1-7 AM): no sound or vibration
      // Reminders reuse one tag per post, so a new one replaces the last. Without renotify,
      // Android shows the replacement silently: "Due in 3 hours" would make no sound.
      renotify: !!data.tag && !data.silent,
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of windows) {
        if (new URL(w.url).origin === self.location.origin) {
          await w.focus();
          // navigate() only works on windows this worker controls; otherwise open the page.
          return w.navigate(target).catch(() => self.clients.openWindow(target));
        }
      }
      return self.clients.openWindow(target);
    })(),
  );
});
