import { useCallback, useEffect, useState } from "react";
import type { PushDevice, PushTestResult } from "../../shared/protocol.ts";
import { api, describeError } from "../api.ts";
import { count, stamp } from "../format.ts";
import { pushState, turnOff, turnOn, type PushState } from "../push.ts";
import { secondaryButton } from "../ui/buttons.ts";

/**
 * Notifications on this device (a button: browsers only ask for permission after a click), the
 * other devices that get them, and a test. These act at once; the form's Save is for the rest.
 * Times are on the home zone's clock (`zone`).
 */
export function NotificationsPart({ zone }: { zone: string }) {
  const [state, setState] = useState<PushState | null>(null);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [devices, setDevices] = useState<PushDevice[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [here, list] = await Promise.all([pushState(), api<PushDevice[]>("/api/push/subscriptions")]);
    setState(here.state);
    setEndpoint(here.endpoint);
    setDevices(list);
  }, []);

  useEffect(() => {
    reload().catch((err: unknown) => setNote(describeError(err)));
  }, [reload]);

  const thisDevice = devices.find((d) => d.endpoint === endpoint) ?? null;

  async function act(fn: () => Promise<string | null>) {
    setBusy(true);
    setNote(null);
    try {
      setNote(await fn());
      await reload();
    } catch (err) {
      // The browser's own refusals (its push service unreachable, say) are DOMExceptions.
      setNote(err instanceof DOMException ? `The browser couldn't do it: ${err.message}` : describeError(err));
    } finally {
      setBusy(false);
    }
  }

  const on = () =>
    act(async () => {
      const result = await turnOn();
      return result === "denied" ? "The browser was told not to allow notifications from Chronos." : null;
    });
  const off = () => act(async () => (await turnOff(thisDevice?.id ?? null), null));
  const remove = (d: PushDevice) =>
    act(async () => {
      if (d.id === thisDevice?.id) await turnOff(d.id);
      else await api(`/api/push/subscriptions/${d.id}`, { method: "DELETE" });
      return null;
    });
  const test = () =>
    act(async () => {
      const r = await api<PushTestResult>("/api/push/test", { method: "POST" });
      return r.failed === 0
        ? `Sent to ${count(r.sent, "device", "devices")}.`
        : `Sent to ${r.sent}; ${count(r.failed, "device", "devices")} failed (see below).`;
    });

  if (state === null) return <p className="text-xs text-stone-400">Checking this device…</p>;

  return (
    <div className="space-y-2">
      {state === "on" && thisDevice && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-gray-700">This device gets a notification at the time of each event.</p>
          <button type="button" className={`${secondaryButton} shrink-0`} disabled={busy} onClick={() => void off()}>
            Turn off here
          </button>
        </div>
      )}
      {(state === "off" || (state === "on" && !thisDevice)) && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-gray-700">This device gets no notifications.</p>
          <button type="button" className={`${secondaryButton} shrink-0`} disabled={busy} onClick={() => void on()}>
            Notify me on this device
          </button>
        </div>
      )}
      {state === "denied" && (
        <p className="text-gray-700">
          This browser blocks notifications from Chronos. To allow them, open the site settings (the icon left of the
          address), set Notifications to Allow, and reload the page.
        </p>
      )}
      {state === "needs-home-screen" && (
        <p className="text-gray-700">
          On an iPhone or iPad, notifications only come to Chronos on the Home Screen: in Safari, tap Share, then Add to
          Home Screen, and open Chronos from there.
        </p>
      )}
      {state === "unsupported" && <p className="text-gray-700">This browser can&apos;t get notifications.</p>}

      {devices.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-100">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-gray-700">
                  {d.label}
                  {d.id === thisDevice?.id && <span className="text-stone-400"> (this device)</span>}
                </p>
                <p className="text-xs text-stone-400">
                  Since {stamp(d.createdAt, zone)}
                  {d.lastSentAt && `, last sent ${stamp(d.lastSentAt, zone)}`}
                </p>
                {d.lastError && <p className="text-xs text-red-600">Last try failed: {d.lastError}</p>}
              </div>
              <button
                type="button"
                className="text-xs text-stone-500 hover:text-red-700 hover:underline"
                disabled={busy}
                onClick={() => void remove(d)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {devices.length > 0 && (
        <button type="button" className={secondaryButton} disabled={busy} onClick={() => void test()}>
          Send a test
        </button>
      )}
      {note && <p className="text-xs text-stone-600">{note}</p>}
    </div>
  );
}
