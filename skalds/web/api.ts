// Calls Skalds's own API under /blog/api. The suite's browser helpers call /api at the root of a
// subdomain; Skalds lives in a folder, so it has these few of its own.
import { signInUrl } from "@axis2/heimdall-client/browser";
import { BASE, type SkaldsMe } from "../shared/protocol.ts";

export { signInUrl };

/** Nobody signed in (noAccess false), or someone whose plan doesn't include Skalds (true). */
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
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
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
    throw new ApiError(res.status, message);
  }
  return body as T;
}

export const fetchMe = () => api<SkaldsMe>("/me");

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

/** Text safe to put in innerHTML. */
export { escapeHtml } from "../shared/markdown.ts";
