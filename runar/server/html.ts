// Copied from Heimdall (heimdall/server/html.ts): modules copy such helpers rather than share them.
// HTML built with a template tag that escapes everything put into it. Only an Html value (from
// html`` or raw()) goes in as is, so a forgotten escape can't happen: forgetting is the safe side.
//
//   html`<p>Hello ${user.name}</p>`            the name is escaped
//   html`<ul>${items.map((i) => html`<li>${i}</li>`)}</ul>`
//   raw(trustedSvg)                            written on purpose, never with user input
//
// Attribute values must be quoted in the template: html`<a title="${text}">`.

export class Html {
  readonly value: string;
  constructor(value: string) {
    this.value = value;
  }
  toString(): string {
    return this.value;
  }
}

type Part = Html | string | number | boolean | null | undefined | readonly Part[];

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

function render(part: Part): string {
  if (part instanceof Html) return part.value;
  if (Array.isArray(part)) return part.map(render).join("");
  if (part === null || part === undefined || part === false || part === true) return "";
  return escapeHtml(String(part));
}

export function html(strings: TemplateStringsArray, ...parts: Part[]): Html {
  let out = strings[0] ?? "";
  for (let i = 0; i < parts.length; i++) out += render(parts[i]) + (strings[i + 1] ?? "");
  return new Html(out);
}

/** Trusted markup, put in without escaping. Never call it with anything a user typed. */
export function raw(markup: string): Html {
  return new Html(markup);
}
