// Importing a file from another outliner: everything lands under a new bullet in the zoomed-in
// one, as a single undo step. The sync queue sends it parent-first in batches of at most 2,000
// ops. The images and files of a CherryTree document follow once the bullets are saved: each is
// uploaded, then takes the place of its name in the text.
import { IMAGE_TYPES, LIMITS, type Op } from "../../shared/protocol.ts";
import { UploadError, uploadOne } from "../files/upload.ts";
import { insertDrafts, type Draft } from "../model/commands.ts";
import type { Outliner } from "../model/outliner.ts";
import { localDate } from "../text/dates.ts";
import { fileMarkup } from "../text/inline.ts";
import { CherryTreeError, parseCherryTree, type Attachment } from "./cherrytree.ts";
import { OpmlError, countDrafts, parseOpml } from "./opml.ts";

/** Puts drafts under a new bullet named after `fileName`. Returns its id, or null if it may not go there. */
function insertImported(o: Outliner, fileName: string, drafts: Draft[]): string | null {
  const label = `Imported ${fileName} ${localDate()}`;
  let id: string | null = null;
  const done = o.run((ctx) => {
    const last = ctx.shown(ctx.root).at(-1) ?? null;
    // Collapsed, so a big import doesn't draw thousands of bullets at once.
    const top: Draft = { content: label, children: drafts, collapsed: drafts.length > 0 };
    const result = insertDrafts(ctx, ctx.root, last, [top]);
    id = result.ids[0]!;
    return { ops: result.ops, caret: { id, offset: label.length } };
  });
  return done ? id : null;
}

/** Imports OPML text under a new bullet named after `fileName`. Returns how many bullets came in. */
export function importOpml(o: Outliner, xml: string, fileName: string): number {
  const { drafts } = parseOpml(xml);
  insertImported(o, fileName, drafts);
  return countDrafts(drafts);
}

/**
 * Imports a CherryTree document (.ctb or .ctd) under a new bullet named after it. The bullets are
 * there when this returns; `uploads` resolves when its images and files are too.
 */
export async function importCherryTree(o: Outliner, file: File): Promise<{ uploads: Promise<void> }> {
  const { drafts, attachments } = parseCherryTree(new Uint8Array(await file.arrayBuffer()), {
    newId: () => crypto.randomUUID(),
    origin: location.origin,
  });
  const id = insertImported(o, file.name, drafts);
  return { uploads: id && attachments.length > 0 ? uploadAttachments(o, attachments) : Promise.resolve() };
}

/** Whether a bullet is there, with every bullet above it. */
function isAlive(o: Outliner, id: string): boolean {
  let node = o.store.get(id);
  while (node && node.deletedAt === null) {
    if (node.parentId === null) return true;
    const parent = o.store.get(node.parentId);
    // The top of a bullet someone shares has no parent here.
    if (!parent) return true;
    node = parent;
  }
  return false;
}

const counted = (n: number) => `${n} ${n === 1 ? "image or file" : "images and files"}`;

/** Uploads a document's images and files, putting each where its name stands. */
async function uploadAttachments(o: Outliner, attachments: readonly Attachment[]): Promise<void> {
  try {
    // The server only takes files into bullets it knows.
    await o.sync.whenSaved();
  } catch (err) {
    const why = (err as Error).message.toLowerCase();
    o.notice(
      `${counted(attachments.length)} of the document couldn’t be uploaded: ${why}. Their names are in the text.`,
    );
    return;
  }
  let failed = 0;
  let reason = "";
  for (const [i, { name, bytes, places }] of attachments.entries()) {
    // The import was undone, or this part of it deleted.
    const place = places.find((p) => isAlive(o, p.id));
    if (!place) continue;
    try {
      const ext = /\.(png|jpe?g|webp)$/i.exec(name)?.[1]!.toLowerCase();
      // The type only says whether to make a preview; the server reads a file's type from its bytes.
      const type = ext ? `image/${ext === "jpg" ? "jpeg" : ext}` : "";
      const file = new File([bytes()], name, { type });
      if (file.size > LIMITS.fileBytes) throw new Error(`a file can be at most ${LIMITS.fileBytes / 1024 / 1024} MB`);
      const saved = await uploadOne(o, place.id, file);
      const markup = fileMarkup(saved.name, `/api/files/${saved.id}`, IMAGE_TYPES.has(saved.type));
      const ops: Op[] = [];
      for (const { id, field, placeholder } of places) {
        // Unless the user took its name out meanwhile.
        const node = o.store.get(id);
        const at = node?.[field].indexOf(placeholder) ?? -1;
        if (!node || at < 0 || !isAlive(o, id)) continue;
        const text = node[field].slice(0, at) + markup + node[field].slice(at + placeholder.length);
        ops.push(field === "content" ? { op: "update", id, content: text } : { op: "update", id, note: text });
      }
      // Part of the import, so undoing the import is still one step.
      o.commit({ ops }, { record: false });
    } catch (err) {
      failed++;
      reason ||= err instanceof Error ? err.message : String(err);
      // The rest would fail the same way: signed out, offline, or the disk is full.
      if (err instanceof UploadError && [0, 401, 409, 507].includes(err.status)) {
        failed += attachments.length - i - 1;
        break;
      }
    }
  }
  if (failed > 0) {
    o.notice(
      `${failed} of the document’s ${counted(attachments.length)} couldn’t be uploaded (${reason}). Their names are in the text.`,
    );
  }
}

/** Why a file can't be imported, for the user, or null if it isn't the file's fault. */
export const importError = (file: File, err: unknown): string | null =>
  err instanceof OpmlError || err instanceof CherryTreeError ? `${file.name}: ${err.message}` : null;

export const isCherryTreeFile = (file: File): boolean => /\.ct[bdzx]$/i.test(file.name);

/** Imports a file the user dropped, telling them if it can't be read. */
export async function importFile(o: Outliner, file: File): Promise<void> {
  try {
    if (isCherryTreeFile(file)) await importCherryTree(o, file);
    else importOpml(o, await file.text(), file.name);
  } catch (err) {
    const why = importError(file, err);
    o.notice(why ?? `Could not import ${file.name}.`);
    if (!why) console.error(err);
  }
}
