// Shows the assistant's notifications and opens the right page when one is tapped. No caching.
self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(self.registration.showNotification(data.title || "Wakeelak", {
    body: data.body, tag: data.tag, renotify: !!data.tag, lang: data.lang, dir: data.dir,
    icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", data: { url: data.url },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/dashboard", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (list) => {
    const open = list.find((c) => new URL(c.url).pathname.startsWith("/dashboard"));
    if (!open) return clients.openWindow(url.href);
    await open.focus();
    return open.navigate(url.href).catch(() => clients.openWindow(url.href));
  }));
});
