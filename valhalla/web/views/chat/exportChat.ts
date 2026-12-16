// A chat as one HTML file you keep: the selected path, day by day, each picture after the message
// it was made from, every image inside the file. Pure: the page fetches the pictures and saves it.
import { segmentsOf } from "../../../shared/emphasis.ts";
import { day, isoDay, stamp } from "../../ui/dates.ts";

/** A picture as the file carries it: its image as a data: URL, and what it shows. */
export interface ExportPicture {
  src: string;
  caption: string;
}

/** One message on the path, as the file shows it. */
export interface ExportTurn {
  speaker: string;
  mine: boolean;
  text: string;
  /** When it was written, as ISO 8601. */
  at: string;
  pictures: ExportPicture[];
}

export interface ExportChat {
  companionName: string;
  chatTitle: string;
  turns: ExportTurn[];
  /** The companion's portrait as a data: URL, or null for none. */
  portrait: string | null;
  /** When the file was made, as ISO 8601. */
  exportedAt: string;
}

const PERSONA = /<user_persona>([\s\S]*?)<\/user_persona>/i;
const NAME_LINE = /^[\s*_#>-]*name[\s*_]*(?::|-|–|—)\s*(.+?)\s*$/im;
const NAMED = /\b(?:named|called|name is)\s+([A-Z][\p{L}'’-]*(?:\s+[A-Z][\p{L}'’-]*){0,2})/u;

/** Trims the quotes, asterisks and full stop a name may be written with. */
const cleanName = (name: string): string =>
  name
    .replace(/^[\s"'“‘*_]+|[\s"'”’*_.,;]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Your name in the story, from the `<user_persona>` section of the companion's profile: a "Name:"
 * line, or "named …", "called …", "name is …", or a first line of one to three words. Null when
 * the profile has no such section, or it gives no name.
 */
export function personaName(profile: string): string | null {
  const section = PERSONA.exec(profile)?.[1];
  if (!section) return null;
  const line = NAME_LINE.exec(section)?.[1];
  if (line) {
    // "Name: Diro, a scholar of the occult" is Diro.
    const name = cleanName(line.split(/[,;(]/)[0] ?? "");
    if (name) return name;
  }
  const named = NAMED.exec(section)?.[1];
  if (named) return cleanName(named);
  const first = cleanName(section.trim().split("\n")[0] ?? "");
  if (first && first.split(" ").length <= 3 && !first.includes(":")) return first;
  return null;
}

/** A file name for the chat: its title, without the characters Windows refuses in one. */
export function fileNameFor(title: string): string {
  const name = title
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "");
  return `${name || "Chat"}.html`;
}

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

/** Text with its line breaks kept. */
const lines = (text: string): string => escapeHtml(text).replace(/\n/g, "<br>");

/**
 * A message's words as paragraphs, with action and ambience (between asterisks) in italics and the
 * asterisks themselves left out, as a book sets them.
 */
export function paragraphsOf(text: string): string {
  const paragraphs: string[] = [];
  let current = "";
  const end = () => {
    const done = current.trim().replace(/^(<br>)+|(<br>)+$/g, "");
    if (done) paragraphs.push(`<p>${done}</p>`);
    current = "";
  };
  for (const segment of segmentsOf(text.replace(/\r\n?/g, "\n"))) {
    if (segment.action) {
      const words = segment.text.replace(/\*+/g, "");
      if (words.trim()) current += `<em>${lines(words)}</em>`;
      continue;
    }
    // A blank line ends a paragraph; the action that was open ended with it.
    const pieces = segment.text.split(/\n{2,}/);
    pieces.forEach((piece, at) => {
      if (at > 0) end();
      current += lines(piece);
    });
  }
  end();
  return paragraphs.join("");
}

const STYLE = `
:root{--bg:#f6f1e7;--page:#fffdf8;--ink:#2b2621;--soft:#776d60;--rule:#ddd2bf;--acc:#8a3b2e}
@media (prefers-color-scheme:dark){:root{--bg:#141210;--page:#1d1a17;--ink:#e6dfd3;--soft:#9d9283;--rule:#38322b;--acc:#d8917f}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:19px/1.7 "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif}
main{max-width:46rem;margin:2rem auto;background:var(--page);padding:3rem clamp(1.2rem,6vw,4rem) 4rem;box-shadow:0 2px 24px #0002}
header{text-align:center;margin-bottom:3rem}h1{font-weight:400;font-size:2.4rem;line-height:1.2;margin:1rem 0 .3rem}
h2{font-weight:400;font-size:1rem;letter-spacing:.15em;text-transform:uppercase;text-align:center;color:var(--soft);margin:3.5rem 0 2rem}
.meta{color:var(--soft);font-style:italic;font-size:.95rem}.portrait{width:11rem;height:11rem;object-fit:cover;object-position:top;border-radius:50%;border:4px solid var(--rule)}
a{color:var(--acc);text-decoration:none}a:hover{text-decoration:underline}nav{text-align:center;font-size:.95rem;margin:1rem 0;line-height:2}
.turn{margin:0 0 1.6rem}.who{font-variant:small-caps;letter-spacing:.08em;color:var(--acc);font-size:1.05rem}.turn p{margin:.2rem 0 .8rem}
.you{border-left:2px solid var(--rule);padding-left:1.1rem}
.plates{display:flex;flex-wrap:wrap;gap:1rem;justify-content:center;margin:2rem 0 2.5rem}
figure{margin:0;flex:1 1 15rem;max-width:27rem;text-align:center;break-inside:avoid}figure img{max-width:100%;height:auto;border-radius:4px;box-shadow:0 3px 14px #0004;cursor:zoom-in}
figcaption{font-size:.85rem;font-style:italic;color:var(--soft);line-height:1.45;margin-top:.6rem}
footer{margin-top:3rem;text-align:center;font-size:.8rem;color:var(--soft)}
dialog{border:0;padding:0;background:none;max-width:96vw;max-height:96vh}dialog img{max-width:96vw;max-height:94vh;display:block;cursor:zoom-out}dialog::backdrop{background:#000d}
@media print{body,main{background:#fff;color:#000;box-shadow:none;margin:0}nav,dialog{display:none}}
`.trim();

// Clicking a picture shows it full size; clicking again, or Escape, closes it.
const SCRIPT =
  "const z=document.getElementById('z');document.addEventListener('click',e=>{" +
  "if(e.target.closest('dialog'))z.close();else if(e.target.matches('figure img')){" +
  "z.firstElementChild.src=e.target.src;z.showModal()}})";

const plates = (pictures: ExportPicture[]): string =>
  pictures.length === 0
    ? ""
    : `<div class=plates>${pictures
        .map(
          (picture) =>
            `<figure><img src="${escapeHtml(picture.src)}" alt="${escapeHtml(picture.caption)}">` +
            (picture.caption ? `<figcaption>${escapeHtml(picture.caption)}</figcaption>` : "") +
            "</figure>",
        )
        .join("")}</div>`;

/** The whole file: one page that needs nothing but itself. */
export function chatHtml({ companionName, chatTitle, turns, portrait, exportedAt }: ExportChat): string {
  const days: { day: string; turns: ExportTurn[] }[] = [];
  for (const turn of turns) {
    const on = day(turn.at);
    const last = days.at(-1);
    if (last && last.day === on) last.turns.push(turn);
    else days.push({ day: on, turns: [turn] });
  }
  const first = days[0]?.day;
  const final = days.at(-1)?.day;
  const span = !first ? "" : first === final ? first : `${first} to ${final}`;
  const anchor = (on: string) => `d${on.replaceAll("-", "")}`;

  const header =
    "<header>" +
    (portrait ? `<img class=portrait src="${escapeHtml(portrait)}" alt="">` : "") +
    `<h1>${escapeHtml(companionName)}</h1>` +
    `<div class=meta>${escapeHtml(chatTitle)}${span ? `<br>${span}` : ""}</div>` +
    (days.length > 1
      ? `<nav>${days.map(({ day: on }) => `<a href="#${anchor(on)}">${on}</a>`).join(" · ")}</nav>`
      : "") +
    "</header>";

  const body = days
    .map(
      ({ day: on, turns: those }) =>
        `<h2 id=${anchor(on)}>${escapeHtml(isoDay(those[0]!.at))}</h2>` +
        those
          .map(
            (turn) =>
              `<div class="turn${turn.mine ? " you" : ""}"><div class=who>${escapeHtml(turn.speaker)}</div>` +
              `${paragraphsOf(turn.text)}</div>${plates(turn.pictures)}`,
          )
          .join(""),
    )
    .join("");

  return (
    "<!DOCTYPE html><html lang=en><meta charset=utf-8>" +
    "<meta name=viewport content='width=device-width,initial-scale=1'>" +
    `<title>${escapeHtml(chatTitle)} · ${escapeHtml(companionName)}</title><style>\n${STYLE}\n</style>` +
    `<body><main>${header}${body}<footer>Exported from Valhalla ${stamp(exportedAt)}</footer></main>` +
    `<dialog id=z><img alt=''></dialog><script>${SCRIPT}</script></body></html>\n`
  );
}
