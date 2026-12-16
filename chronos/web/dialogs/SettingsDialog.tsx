import { useMemo, useState } from "react";
import { NOTIFY_BEFORE, type Calendar, type Settings } from "../../shared/protocol.ts";
import { isZone } from "../../shared/zones.ts";
import { offsetText } from "../format.ts";
import { TimeField } from "../inputs/TimeField.tsx";
import { Dialog } from "../ui/Dialog.tsx";
import { closeDialog } from "../ui/closeDialog.ts";
import { label, primaryButton, secondaryButton, textInput } from "../ui/buttons.ts";
import { NotificationsPart } from "./NotificationsPart.tsx";

interface SettingsDialogProps {
  settings: Settings;
  calendars: Calendar[];
  /** true when it worked (the dialog then closes) */
  onSave: (settings: Settings) => Promise<boolean>;
  onClose: () => void;
}

const DURATIONS = [15, 30, 45, 60, 90, 120, 180];
const ALL_DAY_AT = ["06:00", "07:00", "08:00", "09:00", "10:00", "12:00"];

/** The home zone every time is shown in, where new events go, how long they last, the daily email and notifications. */
export function SettingsDialog({ settings, calendars, onSave, onClose }: SettingsDialogProps) {
  const [zone, setZone] = useState(settings.homeZone);
  const [calendarId, setCalendarId] = useState(settings.defaultCalendarId ?? "");
  const [duration, setDuration] = useState(settings.defaultDuration);
  const [dailyEmail, setDailyEmail] = useState(settings.dailyEmail);
  const [dailyEmailTime, setDailyEmailTime] = useState(settings.dailyEmailTime);
  const [notifyBefore, setNotifyBefore] = useState(settings.notifyBefore);
  const [allDayAt, setAllDayAt] = useState(settings.allDayAt);
  const [busy, setBusy] = useState(false);
  const zones = useMemo(() => Intl.supportedValuesOf("timeZone"), []);
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const valid = isZone(zone) && !zone.startsWith("UTC+") && !zone.startsWith("UTC-");

  return (
    <Dialog title="Settings" onClose={onClose}>
      <form
        className="space-y-5 text-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          setBusy(true);
          const saved = await onSave({
            homeZone: zone,
            defaultCalendarId: calendarId || null,
            defaultDuration: duration,
            dailyEmail,
            dailyEmailTime,
            notifyBefore,
            allDayAt,
          });
          setBusy(false);
          if (saved) closeDialog(form);
        }}
      >
        <div>
          <label htmlFor="settings-zone" className={label}>
            Home time zone
          </label>
          <input
            id="settings-zone"
            data-autofocus
            list="settings-zones"
            value={zone}
            onChange={(e) => setZone(e.target.value)}
            className={`${textInput} ${valid ? "" : "border-red-300"}`}
          />
          <datalist id="settings-zones">
            {zones.map((z) => (
              <option key={z} value={z} />
            ))}
          </datalist>
          <p className="mt-1 text-xs text-stone-500">
            {valid ? `Now ${offsetText(zone)}. ` : "Not a time zone. "}
            Every time is shown on this zone&apos;s clock. Changing it moves timed events on the screen, not in time;
            all-day events stay on their days.
            {browserZone !== zone && (
              <>
                {" "}
                <button type="button" className="text-indigo-700 hover:underline" onClick={() => setZone(browserZone)}>
                  Use this device&apos;s ({browserZone})
                </button>
              </>
            )}
          </p>
          <p className="mt-1 text-xs text-stone-400">
            Times in files that name no zone were read in the home zone of the day they were imported.
          </p>
        </div>

        <div>
          <label htmlFor="settings-calendar" className={label}>
            New events go into
          </label>
          <select
            id="settings-calendar"
            value={calendarId}
            onChange={(e) => setCalendarId(e.target.value)}
            className={textInput}
          >
            <option value="">The first calendar</option>
            {calendars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="settings-duration" className={label}>
            New events last
          </label>
          <select
            id="settings-duration"
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value))}
            className={textInput}
          >
            {DURATIONS.map((m) => (
              <option key={m} value={m}>
                {m < 60
                  ? `${m} minutes`
                  : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")} h`}
              </option>
            ))}
          </select>
        </div>

        <div>
          <span className={label}>Daily email</span>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2">
              <input
                id="settings-daily-email"
                type="checkbox"
                checked={dailyEmail}
                onChange={(e) => setDailyEmail(e.target.checked)}
              />
              Email me the day&apos;s events at
            </label>
            <div className="w-20">
              <TimeField
                id="settings-daily-email-time"
                value={dailyEmailTime}
                onChange={setDailyEmailTime}
                label="Daily email time"
              />
            </div>
          </div>
          <p className="mt-1 text-xs text-stone-500">
            Only on days with events, from the calendars you have shown, at this time in the home zone. It goes to your
            account&apos;s email address. Turned on after today&apos;s time, today&apos;s comes at once.
          </p>
        </div>

        <section className="space-y-3 border-t border-gray-100 pt-4" aria-labelledby="settings-notifications">
          <h3 id="settings-notifications" className="text-sm font-medium text-gray-700">
            Notifications
          </h3>
          <NotificationsPart zone={settings.homeZone || "UTC"} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="settings-notify" className={label}>
                Timed events
              </label>
              <select
                id="settings-notify"
                value={notifyBefore}
                onChange={(e) => setNotifyBefore(Number(e.target.value))}
                className={textInput}
              >
                {NOTIFY_BEFORE.map((m) => (
                  <option key={m} value={m}>
                    {m === 0 ? "At the start" : `${m} minutes before`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="settings-all-day" className={label}>
                All-day events
              </label>
              <select
                id="settings-all-day"
                value={allDayAt ?? ""}
                onChange={(e) => setAllDayAt(e.target.value || null)}
                className={textInput}
              >
                <option value="">Never</option>
                {[...new Set([...ALL_DAY_AT, ...(allDayAt ? [allDayAt] : [])])].sort().map((t) => (
                  <option key={t} value={t}>
                    {`${t} on the first day`}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="text-xs text-stone-400">
            For the calendars you show, yours and those shared with you, on the home zone&apos;s clock. These two
            choices apply to every device.
          </p>
        </section>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className={secondaryButton} onClick={(e) => closeDialog(e.currentTarget)}>
            Cancel
          </button>
          <button type="submit" className={primaryButton} disabled={busy || !valid}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}
