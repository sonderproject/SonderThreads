// Service worker: shows push notifications and opens the app when one is tapped.
// Offline screen (Dec 2, 2026, every signed-in user): the page sends "offline-on" (components/OfflineReady.tsx),
// which saves /offline.html; with no connection, a page load then shows it instead of the browser's error.
// Without that saved copy (everyone else), a failed load fails exactly as before.
const OFFLINE_CACHE = "sd-offline-v1";

self.addEventListener("message", (event) => {
  const type = event.data && event.data.type;
  if (type === "offline-on") event.waitUntil(caches.open(OFFLINE_CACHE).then((c) => c.add("/offline.html")));
  if (type === "offline-off") event.waitUntil(caches.delete(OFFLINE_CACHE));
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    fetch(event.request).catch(async () => (await caches.match("/offline.html", { cacheName: OFFLINE_CACHE })) || Response.error()),
  );
});
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: event.data ? event.data.text() : "Surfdesk" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Surfdesk", {
      body: data.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: data.url || "/notifications", taskToken: data.taskToken || null },
      // Morning summary: act on the top task without opening the app (iPhone shows no buttons; tapping opens Home).
      actions: data.taskToken
        ? [{ action: "done", title: "Done" }, { action: "tomorrow", title: "Tomorrow" }]
        : [],
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const token = event.notification.data && event.notification.data.taskToken;
  if (token && (event.action === "done" || event.action === "tomorrow")) {
    event.waitUntil(
      fetch("/api/push/task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, action: event.action }),
      }).catch(() => undefined),
    );
    return;
  }
  const url = new URL(event.notification.data?.url || "/notifications", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (w.url.startsWith(self.location.origin) && "focus" in w) {
          w.navigate(url);
          return w.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
