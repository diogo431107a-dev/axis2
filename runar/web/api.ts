// Calls Runar's own API under /wiki/api. The suite's browser helpers call /api at the root of a
// subdomain; Runar lives in a folder, so it has these few of its own.
import { signInUrl } from "@axis2/heimdall-client/browser";
import { BASE, type RunarMe } from "../shared/protocol.ts";

export { signInUrl };

/** Nobody signed in (noAccess false), or someone whose plan doesn’t include Runar (true). */
export class SignedOut extends Error {
  readonly loginUrl: string;
  readonly noAccess: boolean;
  constructor(loginUrl: string, noAccess: boolean) {
    super(noAccess ? "No access" : "Not signed in");
    this.loginUrl = loginUrl;
    this.noAccess = noAccess;
  }
}

/** The answer's error message, for the page. */
export class ApiError extends Error {
  readonly status: number;
  /** The rest of the answer: { conflict }, { slug, title } of a clashing page, { gone }. */
  readonly data: Record<string, unknown>;
  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}/api${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init.headers },
  });
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.status === 401) {
    throw new SignedOut(String(body?.loginUrl ?? ""), body?.noAccess === true);
  }
  if (!res.ok) {
    const message = typeof body?.error === "string" ? body.error : `The server answered ${res.status}.`;
    throw new ApiError(res.status, message, body ?? {});
  }
  return body as T;
}

export const fetchMe = () => api<RunarMe>("/me");

/** A short message shown on the next page this tab opens (after saving, say). */
const FLASH = "runar.flash";
export const flash = (message: string): void => sessionStorage.setItem(FLASH, message);
export function takeFlash(): string | null {
  const message = sessionStorage.getItem(FLASH);
  sessionStorage.removeItem(FLASH);
  return message;
}

/** Shows a short message at the bottom of the page, with Undo when `undo` is given. */
export function toast(message: string, undo?: () => void): void {
  const box = document.getElementById("toast");
  const text = document.getElementById("toast-text");
  const button = document.getElementById("toast-undo");
  if (!box || !text || !button) return;
  text.textContent = message;
  button.hidden = !undo;
  button.onclick = () => {
    box.classList.remove("on");
    undo?.();
  };
  box.hidden = false;
  requestAnimationFrame(() => box.classList.add("on"));
  window.setTimeout(() => box.classList.remove("on"), 8000);
}

/** Asks a yes-or-no question in the page's dialog; resolves true for OK. */
export function ask(question: string, ok: string): Promise<boolean> {
  const dlg = document.getElementById("dlg");
  const text = document.getElementById("dlgt");
  const yes = document.getElementById("dok") as HTMLButtonElement | null;
  const no = document.getElementById("dno") as HTMLButtonElement | null;
  if (!dlg || !text || !yes || !no) return Promise.resolve(window.confirm(question));
  const back = document.activeElement as HTMLElement | null;
  text.textContent = question;
  yes.textContent = ok;
  dlg.hidden = false;
  yes.focus();
  return new Promise((resolve) => {
    const done = (answer: boolean) => {
      dlg.hidden = true;
      yes.onclick = no.onclick = dlg.onclick = null;
      document.removeEventListener("keydown", onKey, true);
      back?.focus();
      resolve(answer);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        done(false);
      }
    };
    yes.onclick = () => done(true);
    no.onclick = () => done(false);
    dlg.onclick = (e) => {
      if (e.target === dlg) done(false);
    };
    document.addEventListener("keydown", onKey, true);
  });
}

/** Text safe to put in innerHTML. */
export { escapeHtml } from "../shared/escape.ts";
