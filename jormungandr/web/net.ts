// Talking to the server: who is signed in, the cards, and the player's game, which is saved whole
// a moment after anything changes. Each save names the revision it builds on; if another tab or
// device saved in between (or an import replaced the game), the server refuses it and this page
// reloads to show the game that counts.
import { signInUrl } from "@axis2/heimdall-client/browser";
import type { Game } from "../shared/save.ts";
import type { CardView } from "../shared/rules.ts";

export interface Me {
  id: string;
  username: string;
  name: string;
  tierLabel?: string;
  accountUrl: string;
  admin: boolean;
}

export interface Answer<T> {
  status: number;
  data: T & { error?: string; loginUrl?: string };
}

let leaving = false;

/** Leaves for Heimdall's sign-in page, which brings the browser back here afterwards. */
export function goSignIn(loginUrl: string): void {
  leaving = true;
  location.replace(signInUrl(loginUrl));
}

/** Calls the API. Never throws: a network failure is status 0 with an error to show. */
export async function api<T = Record<string, unknown>>(
  method: string,
  path: string,
  body?: unknown,
): Promise<Answer<T>> {
  let res: Response;
  try {
    res = await fetch("/api" + path, {
      method,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return {
      status: 0,
      data: { error: "Can't reach Jörmungandr. Check the connection and try again." } as Answer<T>["data"],
    };
  }
  const data = (res.status === 204 ? {} : await res.json().catch(() => ({}))) as Answer<T>["data"];
  if (res.status === 401 && data.loginUrl) goSignIn(data.loginUrl);
  return { status: res.status, data };
}

// ---- The cards -------------------------------------------------------------------------------

export interface CardList {
  version: number;
  cards: CardView[];
}

let cardsVersion = -1;
let cardsCheckedAt = 0;

export async function loadCards(): Promise<CardList | null> {
  const { status, data } = await api<CardList>("GET", "/cards");
  if (status !== 200) return null;
  cardsVersion = data.version;
  cardsCheckedAt = Date.now();
  return data;
}

/**
 * The cards again, if they changed since they were loaded and a minute has passed since the last
 * look. Asked only when the player comes back to the tab or moves around, never on a timer, so an
 * open tab nobody looks at lets Jörmungandr stop and free its memory.
 */
export async function cardsIfChanged(): Promise<CardList | null> {
  if (Date.now() - cardsCheckedAt < 60_000) return null;
  cardsCheckedAt = Date.now();
  const { status, data } = await api<CardList>("GET", "/cards");
  if (status !== 200 || data.version === cardsVersion) return null;
  cardsVersion = data.version;
  return data;
}

// ---- The game --------------------------------------------------------------------------------

const NOTICE_KEY = "jormungandr:notice";
let revision = 0;
let savedJson: string | null = null;
let saving = false;
/** The game to save: set once the game is loaded. */
let current: (() => Game) | null = null;
/** Told when saving starts working or stops working. */
let onStatus: (status: SaveStatus) => void = () => {};

export type SaveStatus = "saved" | "saving" | "failing";

/** Reloads the page with a notice to show after it. */
function reloadWith(notice: string): void {
  leaving = true;
  try {
    sessionStorage.setItem(NOTICE_KEY, notice);
  } catch {
    // storage unavailable: reload without the notice
  }
  location.reload();
}

/** The notice the last page left, once. */
export function takeNotice(): string {
  try {
    const n = sessionStorage.getItem(NOTICE_KEY) ?? "";
    sessionStorage.removeItem(NOTICE_KEY);
    return n;
  } catch {
    return "";
  }
}

/** The player's saved game and its revision, null before their first, or an error to show. */
export async function loadGame(): Promise<{ game: Game | null; error?: string }> {
  const { status, data } = await api<{ revision: number; game: Game }>("GET", "/save");
  if (status === 200) {
    revision = data.revision;
    savedJson = JSON.stringify(data.game);
    return { game: data.game };
  }
  if (status === 404) {
    revision = 0;
    savedJson = null;
    return { game: null };
  }
  return { game: null, error: data.error ?? "Couldn't load your game. Try again in a moment." };
}

/** Starts saving `game()` whenever it changes. */
export function keepSaved(game: () => Game, status: (s: SaveStatus) => void): void {
  current = game;
  onStatus = status;
  setInterval(() => void saveNow(), 1000);
  addEventListener("pagehide", () => void saveNow(true));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void saveNow(true);
  });
}

/** Saves the game now if it changed since the last save. */
export async function saveNow(keepalive = false): Promise<void> {
  if (!current || saving || leaving) return;
  const json = JSON.stringify(current());
  if (json === savedJson) return;
  saving = true;
  onStatus("saving");
  const body = `{"baseRevision":${revision},"game":${json}}`;
  try {
    const res = await fetch("/api/save", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body,
      // A page being closed may only send small bodies this way; a bigger game is sent normally.
      keepalive: keepalive && body.length < 60_000,
    });
    const data = (await res.json().catch(() => ({}))) as { revision?: number; loginUrl?: string };
    if (res.ok && typeof data.revision === "number") {
      revision = data.revision;
      savedJson = json;
      onStatus("saved");
    } else if (res.status === 409) {
      reloadWith("This game was played on another device or tab, or replaced from Your data. Showing the latest.");
    } else if (res.status === 401 && data.loginUrl) {
      // The Heimdall session ended (or the plan did). Signing in again brings back the last save.
      goSignIn(data.loginUrl);
    } else onStatus("failing");
  } catch {
    onStatus("failing");
  } finally {
    saving = false;
  }
}
