// Push notifications in the browser: the service worker (public/sw.js), whether this device can
// get notifications, and turning them on and off here. The server sends them (server/push.ts).
import type { PushDevice, PushSubscriptionFields } from "../shared/protocol.ts";
import { api } from "./api.ts";

/** What this device can do about notifications. */
export type PushState =
  /** no service workers or Web Push here (an old browser, or not https) */
  | "unsupported"
  /** an iPhone or iPad in a Safari tab: only a Home Screen web app gets them */
  | "needs-home-screen"
  /** the person said no to this site; only the browser's site settings can undo it */
  | "denied"
  | "off"
  | "on";

const isAppleMobile = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); // iPadOS says it is a Mac

const isStandalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

const supported = () =>
  window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Registers the service worker, so notifications reach this device with no tab open. */
export function registerServiceWorker(): void {
  if (!supported()) return;
  navigator.serviceWorker.register("/sw.js").catch((err: unknown) => console.error("Service worker:", err));
}

async function subscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export async function pushState(): Promise<{ state: PushState; endpoint: string | null }> {
  if (!supported()) {
    return { state: isAppleMobile() && !isStandalone() ? "needs-home-screen" : "unsupported", endpoint: null };
  }
  if (Notification.permission === "denied") return { state: "denied", endpoint: null };
  const sub = await subscription();
  return sub && Notification.permission === "granted"
    ? { state: "on", endpoint: sub.endpoint }
    : { state: "off", endpoint: null };
}

/** base64url → bytes, for applicationServerKey. */
function bytes(base64url: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

/** "Firefox on Windows", from the user agent: only to tell the devices apart in the list. */
export function deviceLabel(ua = navigator.userAgent): string {
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /OPR\//.test(ua)
        ? "Opera"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "A browser";
  const system = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(ua)
            ? "macOS"
            : /Linux/.test(ua)
              ? "Linux"
              : null;
  return system ? `${browser} on ${system}` : browser;
}

/**
 * Asks the browser for permission (it must follow a click), subscribes at its push service and
 * tells Chronos. Answers the new state: "on", or "denied"/"off" when the person said no.
 */
export async function turnOn(): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const { publicKey } = await api<{ publicKey: string }>("/api/push/key");
  const registration = await navigator.serviceWorker.ready;
  let sub = await registration.pushManager.getSubscription();
  // A subscription made with another key (Chronos's keys were made again) can't be used.
  if (sub) {
    const key = sub.options.applicationServerKey;
    const same = key && new Uint8Array(key).every((b, i) => b === bytes(publicKey)[i]);
    if (!same) {
      await sub.unsubscribe();
      sub = null;
    }
  }
  sub ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) });
  const json = sub.toJSON();
  const body: PushSubscriptionFields = {
    endpoint: sub.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
    label: deviceLabel(),
  };
  await api<PushDevice>("/api/push/subscriptions", { method: "POST", body });
  return "on";
}

/** Stops notifications on this device: here, and at Chronos (`id`, when Chronos lists it). */
export async function turnOff(id: string | null): Promise<void> {
  const sub = await subscription();
  if (sub) await sub.unsubscribe();
  if (id) await api(`/api/push/subscriptions/${id}`, { method: "DELETE" });
}
