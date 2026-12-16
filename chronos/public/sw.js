// Chronos's service worker. It only does notifications: it shows the ones the server pushes (see
// server/push.ts), even with no Chronos tab open, and a click opens Chronos on that event. It caches
// nothing, so the page always comes from the server as before.

/** base64url → bytes, for applicationServerKey (not every browser takes the text). */
function bytes(base64url) {
  const text = atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

self.addEventListener("install", () => {
  // A new version takes over at once; there is no cache to keep in step with the page.
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  /** @type {{ title: string; body: string; tag: string; url: string }} */
  let message = { title: "Chronos", body: "", tag: "chronos", url: "/" };
  try {
    message = { ...message, ...event.data.json() };
  } catch {
    // Not JSON (or no data): show the bare notification rather than nothing.
  }
  event.waitUntil(
    self.registration.showNotification(message.title, {
      body: message.body,
      tag: message.tag,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: message.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) {
        await open.focus();
        return open.navigate(url);
      }
      return self.clients.openWindow(url);
    })(),
  );
});

// The browser renewed the subscription (rare): tell Chronos the new one. The old one answers
// "gone" at the next notification and is forgotten then.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const { publicKey } = await (await fetch("/api/push/key")).json();
      const subscription = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: bytes(publicKey),
      });
      await fetch("/api/push/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...subscription.toJSON(), label: "" }),
      });
    })(),
  );
});
