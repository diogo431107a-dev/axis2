import { useState } from "react";
import { Contact as ContactIcon, Download, Upload } from "lucide-react";
import { SignedOutError } from "@axis2/heimdall2-client/browser";
import {
  WORDS,
  applyImport,
  changesAnything,
  downloadData,
  errorText,
  previewImport,
  type ImportResult,
} from "@axis2/data-exchange/browser";
import type { ExportContact, Group, ImportResult as VcardResult } from "../../shared/protocol.ts";
import { api } from "../api.ts";
import { download, fileName } from "../download.ts";
import { count } from "../format.ts";
import { parseVcards, writeVcards } from "../io/vcard.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { closeDialog } from "../ui/closeDialog.ts";
import { dangerButton, primaryButton, secondaryButton } from "../ui/buttons.ts";

/** What each kind in the import's counts is called here. */
const KINDS: Record<string, string> = { contacts: "Contacts", groups: "Groups", settings: "Settings" };

interface YourDataDialogProps {
  /** the group being looked at, which can be exported on its own as vCard */
  group: Group | null;
  /** after a vCard import, which adds contacts */
  onImported: () => void;
  onError: (err: unknown) => void;
  onClose: () => void;
}

/** What vCard needs of the JSON export (GET /api/data): contacts, their groups by id. */
interface DataFile {
  exportedAt: string;
  groups: { id: string; name: string }[];
  contacts: (ExportContact & { id: string })[];
}

/** The file's contacts as vCard writes them: groups by name. */
async function vcardContacts(): Promise<{ contacts: ExportContact[]; day: string }> {
  const file = await api<DataFile>("/api/data");
  const names = new Map(file.groups.map((g) => [g.id, g.name]));
  const contacts = file.contacts.map(({ id: _id, groups, ...c }) => ({
    ...c,
    groups: groups.map((g) => names.get(g)!).filter(Boolean),
  }));
  return { contacts, day: file.exportedAt.slice(0, 10) };
}

/**
 * Your data, the one place to get data in and out, each format's export and import side by side:
 * everything as JSON, imported back in its place; and vCard to and from phones and other apps.
 */
export function YourDataDialog({ group, onImported, onError, onClose }: YourDataDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [chosen, setChosen] = useState<{ name: string; text: string; result: ImportResult } | null>(null);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      await work();
    } catch (err) {
      if (err instanceof SignedOutError) return onError(err);
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const choose = (file: File) =>
    run(async () => {
      setChosen(null);
      const text = await file.text();
      setChosen({ name: file.name, text, result: await previewImport(text) });
    });

  const exportVcard = (only: Group | null) =>
    run(async () => {
      const { contacts, day } = await vcardContacts();
      const chosen = only ? contacts.filter((c) => c.groups.includes(only.name)) : contacts;
      download(only ? fileName(only.name, "vcf") : `vinr-${day}.vcf`, "text/vcard", writeVcards(chosen));
      setNote(`Exported ${count(chosen.length, "contact", "contacts")}.`);
    });

  const importVcard = (file: File) =>
    run(async () => {
      const read = parseVcards(await file.text());
      if (read.contacts.length === 0) throw new Error("That file has no contacts in it.");
      const notes: string[] = [];
      if (read.skipped) notes.push(`Skipped ${count(read.skipped, "card", "cards")} without a name, phone or email.`);
      if (read.trimmed) {
        notes.push(
          `${count(read.trimmed, "card had", "cards had")} more phones, emails or addresses than Vinr keeps; the first ones were kept.`,
        );
      }
      const photos = read.ignored.get("PHOTO");
      if (photos) notes.push(`Photos aren't kept (${count(photos, "card had one", "cards had one")}).`);
      const r = await api<VcardResult>("/api/import", {
        method: "POST",
        body: { format: "vcard", groups: [], contacts: read.contacts },
      });
      const parts = [
        count(r.added, "new contact", "new contacts"),
        r.merged && `${count(r.merged, "contact", "contacts")} filled in with what they lacked`,
        r.unchanged && `${count(r.unchanged, "contact", "contacts")} already here`,
        r.groups && count(r.groups, "new group", "new groups"),
      ].filter(Boolean);
      setNote([`Imported: ${parts.join(", ")}.`, ...notes].join(" "));
      onImported();
    });

  const apply = () =>
    chosen &&
    run(async () => {
      await applyImport(chosen.text);
      location.reload(); // the contacts on the page are the file's now
    });

  return (
    <Dialog title={WORDS.title} onClose={onClose}>
      <div className="space-y-5 text-sm">
        <section className="space-y-2">
          <h3 className="font-medium text-gray-800">{WORDS.jsonHeading}</h3>
          <p className="text-stone-500">{WORDS.jsonText("Vinr")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryButton} disabled={busy} onClick={() => void run(downloadData)}>
              <Download className="h-4 w-4" aria-hidden /> Download
            </button>
            <label className={`${secondaryButton} cursor-pointer`}>
              <Upload className="h-4 w-4" aria-hidden /> {WORDS.importButton}
              <input
                type="file"
                accept=".json,application/json"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void choose(file);
                }}
              />
            </label>
          </div>

          {chosen && (
            <div className="rounded-lg border border-gray-200 p-3">
              <p className="truncate text-gray-700" title={chosen.name}>
                {chosen.name}
              </p>
              <table className="mt-2 w-full text-right tabular-nums">
                <thead className="text-xs text-stone-400">
                  <tr>
                    <th className="text-left font-normal">{WORDS.columns.kind}</th>
                    <th className="font-normal">{WORDS.columns.added}</th>
                    <th className="font-normal">{WORDS.columns.changed}</th>
                    <th className="font-normal">{WORDS.columns.deleted}</th>
                    <th className="font-normal">{WORDS.columns.unchanged}</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(chosen.result.summary).map(([kind, c]) => (
                    <tr key={kind} className="text-gray-700">
                      <td className="text-left">{KINDS[kind] ?? kind}</td>
                      <td>{c.added}</td>
                      <td>{c.changed}</td>
                      <td className={c.deleted > 0 ? "font-semibold text-red-600" : ""}>{c.deleted}</td>
                      <td className="text-stone-400">{c.unchanged}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {changesAnything(chosen.result.summary) ? (
                <div className="mt-3 flex justify-end gap-2">
                  <button type="button" className={secondaryButton} disabled={busy} onClick={() => setChosen(null)}>
                    Cancel
                  </button>
                  <button type="button" className={dangerButton} disabled={busy} onClick={() => void apply()}>
                    {WORDS.applyButton}
                  </button>
                </div>
              ) : (
                <p className="mt-2 text-stone-500">{WORDS.nothingToChange}</p>
              )}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="font-medium text-gray-800">vCard (.vcf)</h3>
          <p className="text-stone-500">
            For phones, Google Contacts, Outlook and other apps; it leaves out favourites and WhatsApp marks. Importing
            adds the file's contacts: someone already here, with the same name and a phone number or email in common, is
            filled in rather than added twice, and nothing is replaced or deleted.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondaryButton} disabled={busy} onClick={() => void exportVcard(null)}>
              <ContactIcon className="h-4 w-4" aria-hidden /> Export all
            </button>
            {group && (
              <button type="button" className={secondaryButton} disabled={busy} onClick={() => void exportVcard(group)}>
                <ContactIcon className="h-4 w-4" aria-hidden /> Export {group.name}
              </button>
            )}
            <label className={`${secondaryButton} cursor-pointer`}>
              <Upload className="h-4 w-4" aria-hidden /> Import vCard…
              <input
                type="file"
                accept=".vcf,.vcard,text/vcard,text/x-vcard"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void importVcard(file);
                }}
              />
            </label>
          </div>
        </section>

        {busy && <p className="text-stone-500">Working…</p>}
        {note && (
          <p role="status" className="text-green-700">
            {note}
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">
            {error}
          </p>
        )}
        <div className="flex justify-end">
          <button type="button" className={secondaryButton} onClick={(e) => closeDialog(e.currentTarget)}>
            Close
          </button>
        </div>
      </div>
    </Dialog>
  );
}
