// Small helpers over node:http: forms, cookies, responses and security headers.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Html } from "./html.ts";

const MAX_BODY_BYTES = 16 * 1024;

export class BodyTooLarge extends Error {}

/** The request's URL-encoded form. */
export function readForm(req: IncomingMessage): Promise<URLSearchParams> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new BodyTooLarge("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(new URLSearchParams(Buffer.concat(chunks).toString("utf8"))));
    req.on("error", reject);
  });
}

export function readCookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}

export function securityHeaders(nonce: string, formTargets: readonly string[]): Record<string, string> {
  return {
    "Content-Security-Policy": [
      "default-src 'none'",
      `style-src 'nonce-${nonce}'`,
      `script-src 'nonce-${nonce}'`,
      "img-src data:",
      `form-action ${["'self'", ...formTargets].join(" ")}`,
      "frame-ancestors 'none'",
      "base-uri 'none'",
    ].join("; "),
    "X-Content-Type-Options": "nosniff",
    // Not "no-referrer": with it, browsers send "Origin: null" on forms, which the origin check needs.
    // Links from email carry a token; same-origin keeps it from ever reaching another site.
    "Referrer-Policy": "same-origin",
    "Cache-Control": "no-store",
    "X-Frame-Options": "DENY",
  };
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

export function sendText(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  res.end(text);
}

/** A file of a page. The browser may keep it, and asks each time whether it is still the same one. */
export function sendFile(
  req: IncomingMessage,
  res: ServerResponse,
  file: { type: string; etag: string; body: Buffer },
): void {
  const headers = { ETag: file.etag, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" };
  // Caddy marks the tag of a file it compressed: W/"…" or "…-gzip".
  const known = (req.headers["if-none-match"] ?? "").includes(file.etag.slice(1, -1));
  if (known) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  const type = { ...headers, "Content-Type": file.type, "Accept-Ranges": "bytes" };
  // Safari plays a recording only from a server that can send it in parts.
  const range = /^bytes=(\d{1,12})-(\d{0,12})$/.exec(req.headers.range ?? "");
  const size = file.body.length;
  if (range && !req.headers["if-range"]) {
    const from = Number(range[1]);
    const to = Math.min(range[2] ? Number(range[2]) : size - 1, size - 1);
    if (from > to) {
      res.writeHead(416, { ...headers, "Content-Range": `bytes */${size}` });
      res.end();
      return;
    }
    const part = file.body.subarray(from, to + 1);
    res.writeHead(206, { ...type, "Content-Range": `bytes ${from}-${to}/${size}`, "Content-Length": part.length });
    res.end(part);
    return;
  }
  res.writeHead(200, { ...type, "Content-Length": size });
  res.end(file.body);
}

export function sendPage(
  res: ServerResponse,
  status: number,
  headers: Record<string, string | string[]>,
  page: Html,
): void {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", ...headers });
  res.end(page.value);
}

export function redirect(res: ServerResponse, location: string, headers: Record<string, string | string[]> = {}): void {
  res.writeHead(303, { Location: location, "Cache-Control": "no-store", ...headers });
  res.end();
}
