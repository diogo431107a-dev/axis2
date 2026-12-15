// Browser side of "Your data": download the data file, preview and apply an import, and manage
// the attachments zip. Calls the module's own /api/data routes (see ./routes.ts).
import { SignedOutError, apiFetch } from "@axis2/heimdall2-client/browser";
import { ARCHIVE_LIFETIME_MS, type ArchiveStatus, type Counts, type ImportResult, type ImportSummary } from "./file.ts";

export type { ArchiveStatus, Counts, ImportResult, ImportSummary };

/** Where the attachments zip downloads from. A plain link, so a big zip streams to disk. */
export const ATTACHMENTS_ZIP_URL = "/api/data/attachments.zip";

/** The message of a failed call: the server's `{ error }` when it sent one. */
export function errorText(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  try {
    const body = JSON.parse(message) as { error?: unknown };
    if (typeof body.error === "string") return body.error;
  } catch {
    // not JSON
  }
  return message;
}

/** Downloads `url` (a file the server sends as an attachment) and saves it under the server's name. */
export async function downloadFile(url: string): Promise<void> {
  const res = await fetch(url, { cache: "no-store" });
  if (res.status === 401) {
    const { loginUrl } = (await res.json().catch(() => ({}))) as { loginUrl?: string };
    if (loginUrl) throw new SignedOutError(loginUrl);
  }
  if (!res.ok) throw new Error(await res.text());
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "download";
  const href = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

/** Downloads the module's data file. */
export const downloadData = (): Promise<void> => downloadFile("/api/data");

/** The file's text, checked to be JSON before it is sent. */
function jsonText(text: string): string {
  try {
    JSON.parse(text);
  } catch (err) {
    throw new Error(`This file isn't valid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  return text;
}

/** What importing the file would do. Nothing is written. */
export async function previewImport(text: string): Promise<ImportResult> {
  return (await apiFetch<ImportResult>("/api/data?preview=1", { method: "PUT", body: jsonText(text) }))!;
}

/** Replaces the data with the file. */
export async function applyImport(text: string): Promise<ImportResult> {
  return (await apiFetch<ImportResult>("/api/data", { method: "PUT", body: jsonText(text) }))!;
}

export async function attachmentStatus(): Promise<ArchiveStatus> {
  return (await apiFetch<ArchiveStatus>("/api/data/attachments"))!;
}

export async function startAttachments(): Promise<ArchiveStatus> {
  return (await apiFetch<ArchiveStatus>("/api/data/attachments", { method: "POST", body: "{}" }))!;
}

export async function deleteAttachments(): Promise<ArchiveStatus> {
  return (await apiFetch<ArchiveStatus>("/api/data/attachments", { method: "DELETE" }))!;
}

/** "1.2 GB", "340 KB" */
export function formatBytes(bytes: number): string {
  const units = ["bytes", "KB", "MB", "GB", "TB"];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return i === 0 ? `${n} ${units[0]}` : `${n.toFixed(n < 10 ? 1 : 0)} ${units[i]}`;
}

/** Whether an import changes anything. */
export function changesAnything(summary: ImportSummary): boolean {
  return Object.values(summary).some((c) => c.added + c.changed + c.deleted > 0);
}

/** The words every module's dialog uses, so they read the same everywhere. */
/**
 * The words of every module's "Your data" dialog: the one place to get data in and out, each
 * format's export and import side by side, the JSON round trip first.
 */
export const WORDS = {
  title: "Your data",
  jsonHeading: "Everything, as JSON",
  jsonText: (module: string) =>
    `Everything you keep in ${module} as one JSON file you can read, edit with any tool and import again. Importing replaces your ${module} data with the file: items are matched by their id, items without an id are added, and anything not in the file is deleted.`,
  exportHeading: "Export",
  exportText: "Everything you keep here, as one JSON file you can read, edit with any tool and import again.",
  importHeading: "Import",
  importText: (module: string) =>
    `Importing replaces your ${module} data with the file: items are matched by their id, items without an id are added, and anything not in the file is deleted.`,
  importButton: "Import…",
  applyButton: "Replace my data",
  nothingToChange: "The file matches your data: nothing would change.",
  exportOnly: (module: string) => `${module} data can be exported, but not imported.`,
  attachmentsHeading: "Attachments",
  attachmentsText: `Your attached files as one zip. The server keeps it for ${ARCHIVE_LIFETIME_MS / 3_600_000} hours, then deletes it.`,
  prepareButton: "Prepare zip",
  preparing: "Preparing the zip…",
  deleteZipButton: "Delete now",
  columns: { kind: "", added: "Added", changed: "Changed", deleted: "Deleted", unchanged: "Unchanged" },
} as const;
