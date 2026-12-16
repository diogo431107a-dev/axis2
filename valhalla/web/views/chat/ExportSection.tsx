// "Download as HTML" in the chat's dialog: the selected path as one page to keep, with its pictures
// inside it. The page is written by exportChat.ts; here the pictures are fetched, made smaller and
// the file saved.
import { useState } from "react";
import { Download } from "lucide-react";
import type { Companion, PathEntry, Picture } from "../../../shared/protocol.ts";
import { api, describeError } from "../../api.ts";
import { Button, Field, inputStyle, Notice } from "../../ui/bits.tsx";
import { fileOf } from "../../ui/watch.ts";
import { chatHtml, fileNameFor, personaName, type ExportPicture, type ExportTurn } from "./exportChat.ts";
import { textOf } from "./message.ts";

/** The long side of a picture in the file, in pixels, and of the portrait at the top. */
const PICTURE_SIDE = 1600;
const PORTRAIT_SIDE = 480;
const JPEG_QUALITY = 0.85;

/** A picture's file as a JPEG data: URL no longer than `side` on its long side. */
async function shrunk(picture: Picture, side: number): Promise<string> {
  const res = await fetch(fileOf(picture));
  if (!res.ok) throw new Error(`Picture ${picture.id}: ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob());
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser can't draw pictures");
  // A JPEG has no transparency: what was see-through becomes white, not black.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}

/** Hands `text` to the browser as a file to save. */
function save(text: string, name: string) {
  const href = URL.createObjectURL(new Blob([text], { type: "text/html;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

export function ExportSection({
  title,
  companion,
  path,
  pictures,
}: {
  title: string;
  companion: Companion;
  path: PathEntry[];
  /** The pictures made from messages on the path. */
  pictures: Picture[];
}) {
  const [userName, setUserName] = useState(() => personaName(companion.profile) ?? "You");
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const run = async () => {
    setError("");
    setNote("");
    setProgress("Preparing…");
    try {
      const profile = (await api<Picture[]>(`/api/companions/${companion.id}/pictures`))
        .filter((picture) => picture.kind === "profile" && picture.status === "done")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      const done = pictures.filter((picture) => picture.status === "done");
      const total = done.length + (profile ? 1 : 0);
      let count = 0;
      let missed = 0;
      const step = () => setProgress(`Preparing pictures… ${++count}/${total}`);

      let portrait: string | null = null;
      if (profile) {
        portrait = await shrunk(profile, PORTRAIT_SIDE).catch(() => (missed++, null));
        step();
      }
      const images = new Map<string, ExportPicture>();
      for (const picture of done) {
        try {
          images.set(picture.id, { src: await shrunk(picture, PICTURE_SIDE), caption: picture.caption });
        } catch {
          missed++;
        }
        step();
      }

      const turns: ExportTurn[] = path
        .map(({ message }) => ({
          speaker: message.role === "user" ? userName.trim() || "You" : companion.name,
          mine: message.role === "user",
          text: textOf(message),
          at: message.at,
          pictures: done
            .filter((picture) => picture.messageId === message.id)
            .flatMap((picture) => images.get(picture.id) ?? []),
        }))
        // A declined turn has no words to keep.
        .filter((turn) => turn.text.trim() !== "");
      save(
        chatHtml({
          companionName: companion.name,
          chatTitle: title,
          turns,
          portrait,
          exportedAt: new Date().toISOString(),
        }),
        fileNameFor(title),
      );
      if (missed > 0) {
        setNote(
          missed === 1
            ? "One picture couldn't be read and was left out."
            : `${missed} pictures couldn't be read and were left out.`,
        );
      }
    } catch (err) {
      setError(describeError(err));
    } finally {
      setProgress(null);
    }
  };

  return (
    <section className="space-y-2 border-t border-rule pt-4">
      <h3 className="text-sm font-medium">Export</h3>
      <p className="text-xs text-faint">
        This chat as one HTML page to keep, as it reads now: day by day, with its pictures inside the file.
      </p>
      <Field label="Your name in the story" hint="Taken from <user_persona> in the companion's profile, when it says.">
        <input className={inputStyle} value={userName} maxLength={80} onChange={(e) => setUserName(e.target.value)} />
      </Field>
      <Button kind="plain" onClick={() => void run()} disabled={progress !== null || path.length === 0}>
        <Download size={14} /> {progress ?? "Download as HTML"}
      </Button>
      <Notice kind="quiet">{note}</Notice>
      <Notice>{error}</Notice>
    </section>
  );
}
