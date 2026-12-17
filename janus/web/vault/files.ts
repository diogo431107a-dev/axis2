// Reading files to attach, and saving attached ones.
import { LIMITS } from "../../shared/protocol.ts";
import type { Draft, NewFile } from "./draft.ts";

const MB = 1024 ** 2;

/** Base64 of bytes, a piece at a time: a whole file is too many arguments for one call. */
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** A file's name as Janus takes it: no slashes or control characters, not too long. */
export function cleanName(name: string): string {
  const clean = name.replace(/[/\\\p{Cc}\p{Cs}]/gu, "_").trim();
  return clean.slice(0, LIMITS.fileNameChars) || "file";
}

const newFile = (name: string, bytes: Uint8Array): NewFile => ({
  key: crypto.randomUUID(),
  name: cleanName(name),
  size: bytes.length,
  data: toBase64(bytes),
});

/** A file the user chose, unchanged. */
export async function readFile(file: File): Promise<NewFile> {
  return newFile(file.name, new Uint8Array(await file.arrayBuffer()));
}

/**
 * A key pasted as text: Unix line endings and one at the very end. Browsers and copying lose
 * that last one, and ssh refuses a private key without it.
 */
export function pastedKey(name: string, text: string): NewFile {
  return newFile(name, new TextEncoder().encode(`${text.replace(/\r\n?/g, "\n").trim()}\n`));
}

/** Why these files can't be attached to the draft as well, or null if they can. */
export function whyNot(draft: Draft, added: readonly { name: string; size: number }[]): string | null {
  const big = added.find((f) => f.size > LIMITS.fileBytes);
  if (big) return `"${big.name}" is bigger than ${LIMITS.fileBytes / MB} MB, the most an attachment can be.`;
  const all = [...draft.files.filter((f) => !draft.removeFiles.includes(f.id)), ...draft.addFiles, ...added];
  if (all.length > LIMITS.entryFiles) return `An entry can have at most ${LIMITS.entryFiles} attachments.`;
  if (all.reduce((sum, f) => sum + f.size, 0) > LIMITS.entryFileBytes) {
    return `An entry's attachments can take at most ${LIMITS.entryFileBytes / MB} MB together.`;
  }
  return null;
}

/** Saves contents as a download. */
export function saveBlob(name: string, blob: Blob): void {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}
