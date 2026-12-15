// The dialogs every module of Axis 2 has, drawn in the game's look: About (from the name at the
// top left) and Your data. And, for admins, the picture panel under a card zoomed in the album.
import {
  WORDS,
  applyImport,
  changesAnything,
  downloadData,
  errorText,
  previewImport,
  type ImportResult,
} from "@axis2/data-exchange/browser";
import { SignedOutError, goToSignIn } from "@axis2/heimdall-client/browser";
import type { CardView } from "../shared/rules.ts";
import { esc, frontH } from "./cards.ts";
import { icon } from "./icons.ts";
import { api } from "./net.ts";

/** Jörmungandr's version and Axis 2's, from their package.json files when Vite builds the page. */
declare const __AXIS_VERSIONS__: { module: string; suite: string };

export function aboutH(closeBtn: string): string {
  return `<div class="dlg"><div class="mhead"><h2>About Jörmungandr</h2>${closeBtn}</div>
 <p class="muted">A collectible card battler: summon cards, grow them with stars and evolutions, and send a team of five against rivals.</p>
 <div class="kv"><div><small>Version</small><b>${esc(__AXIS_VERSIONS__.module)}</b></div><div><small>Axis 2</small><b>${esc(__AXIS_VERSIONS__.suite)}</b></div></div>
 ${import.meta.env.DEV ? '<p class="note">Development: these are the numbers of the last release.</p>' : ""}
 <p class="note">Jörmungandr starts when someone opens it and rests after an hour without visits, so the first visit after a quiet spell takes a moment longer.</p></div>`;
}

// ---- Your data -------------------------------------------------------------------------------

export interface DataState {
  busy: boolean;
  error: string;
  chosen: { name: string; text: string; result: ImportResult } | null;
}

const KINDS: Record<string, string> = { games: "Game" };

export function dataH(d: DataState, closeBtn: string): string {
  const dis = d.busy ? " disabled" : "";
  let chosen = "";
  if (d.chosen) {
    const rows = Object.entries(d.chosen.result.summary)
      .map(
        ([kind, c]) =>
          `<tr><td>${esc(KINDS[kind] ?? kind)}</td><td class="n">${c.added}</td><td class="n">${c.changed}</td><td class="n${c.deleted > 0 ? " del" : ""}">${c.deleted}</td><td class="n muted">${c.unchanged}</td></tr>`,
      )
      .join("");
    chosen = `<div class="panel"><p><b>${esc(d.chosen.name)}</b></p>
 <table><thead><tr><th>${WORDS.columns.kind}</th><th class="n">${WORDS.columns.added}</th><th class="n">${WORDS.columns.changed}</th><th class="n">${WORDS.columns.deleted}</th><th class="n">${WORDS.columns.unchanged}</th></tr></thead><tbody>${rows}</tbody></table>
 ${
   changesAnything(d.chosen.result.summary)
     ? `<div class="brow"><button class="btn" data-act="dataCancel"${dis}>Cancel</button><button class="btn danger" data-act="dataApply"${dis}>${WORDS.applyButton}</button></div>`
     : `<p class="muted">${WORDS.nothingToChange}</p>`
 }</div>`;
  }
  return `<div class="dlg"><div class="mhead"><h2>${WORDS.title}</h2>${closeBtn}</div>
 <h3>${WORDS.jsonHeading}</h3>
 <p class="muted">${esc(WORDS.jsonText("Jörmungandr"))}</p>
 <p class="muted">The file holds your whole game: purse, cards, team, showcase, album and counts. Cards are named by their id, and a card the game doesn't have is refused. Write <code>"game": null</code> to start over at your next visit.</p>
 <div class="brow"><button class="btn" data-act="dataDownload"${dis}>${icon("download")}Download</button><label class="btn${d.busy ? " off" : ""}">${icon("upload")}${WORDS.importButton}<input type="file" id="dataFile" accept=".json,application/json" hidden${dis}></label></div>
 ${chosen}
 ${d.error ? `<p class="err">${esc(d.error)}</p>` : ""}</div>`;
}

/** Runs a Your data action. Returns false for an action that isn't one. */
export function dataEvent(act: string, d: DataState, redraw: () => void, input?: HTMLInputElement): boolean {
  const run = async (work: () => Promise<void>) => {
    d.busy = true;
    d.error = "";
    redraw();
    try {
      await work();
    } catch (err) {
      if (err instanceof SignedOutError) return goToSignIn(err);
      d.error = errorText(err);
    } finally {
      d.busy = false;
      redraw();
    }
  };
  switch (act) {
    case "dataDownload":
      void run(downloadData);
      return true;
    case "file": {
      const file = input?.files?.[0];
      if (input) input.value = ""; // the same file can be chosen again
      if (!file) return true;
      void run(async () => {
        d.chosen = null;
        const text = await file.text();
        d.chosen = { name: file.name, text, result: await previewImport(text) };
      });
      return true;
    }
    case "dataCancel":
      d.chosen = null;
      redraw();
      return true;
    case "dataApply":
      if (d.chosen) {
        const text = d.chosen.text;
        void run(async () => {
          await applyImport(text);
          location.reload(); // the game on the page is the file's now
        });
      }
      return true;
  }
  return false;
}

// ---- Pictures (admins) -----------------------------------------------------------------------

const STAGES = ["Base", "+1", "+2"];

/** Under a zoomed card: the stage's picture in the card's frame, and upload or remove it. */
export function artPanelH(d: CardView, e: number): string {
  const own = d.art[e];
  const shows = own
    ? "its own picture"
    : d.art.slice(0, e).some(Boolean)
      ? `the ${STAGES[d.art.slice(0, e).findLastIndex(Boolean)]} picture`
      : "a drawing, until it gets a picture";
  return `<div class="panel artp"><div class="ph"><h3>Picture</h3><div class="quick">${STAGES.map(
    (s, k) => `<button class="chip" data-act="artStage" data-e="${k}" aria-pressed="${k === e}">${s}</button>`,
  ).join("")}</div></div>
 <div class="artrow"><div class="artcard">${frontH({ id: d.id, s: 0, e })}</div><div class="minfo">
 <p>${STAGES[e]} shows ${shows}.${e === 2 ? " +3 and +4 show it too." : ""}</p>
 <p class="note">Everyone sees a new picture at once. A JPEG, PNG or WebP up to 20 MB, portrait (832 × 1216 suits the frame). The name band covers the bottom third, so the face belongs in the upper two-thirds.</p>
 <div class="acts"><label class="btn pri">${icon("upload")}Upload…<input type="file" id="artFile" accept="image/jpeg,image/png,image/webp" hidden></label>${own ? `<button class="btn" data-act="artRemove">${icon("trash")}Remove</button>` : ""}</div></div></div></div>`;
}

/** Base64 of a file's bytes. */
function base64(file: File): Promise<string> {
  return new Promise((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => fail(r.error ?? new Error("The file couldn't be read"));
    r.readAsDataURL(file);
  });
}

/** Gives a card's stage the picture in `file`. Returns an error to show, or null. */
export async function uploadArt(card: string, stage: number, file: File): Promise<string | null> {
  if (file.size > 20 * 1024 * 1024) return "The picture is larger than 20 MB";
  const { status, data } = await api("PUT", `/art/${card}/${stage}`, { image: await base64(file) });
  return status === 200 ? null : (data.error ?? "The picture couldn't be saved");
}

export async function removeArt(card: string, stage: number): Promise<string | null> {
  const { status, data } = await api("DELETE", `/art/${card}/${stage}`);
  return status === 204 ? null : (data.error ?? "The picture couldn't be removed");
}
