// Valgrind's API: a request handler for node:http, so tests can run it against a stand-in
// Heimdall. index.ts starts it with the settings from the environment. The game itself runs in
// the browser and Caddy serves it; the API only says who is signed in, which is what keeps the
// game to the plans that include it.
import type { IncomingMessage, ServerResponse } from "node:http";
import { heimdallAuth, type HeimdallOptions } from "@axis2/heimdall-client/server";

export interface AppOptions {
  /** Overrides for the Heimdall client, e.g. a stand-in's address in tests. */
  heimdall?: HeimdallOptions;
}

export type App = (req: IncomingMessage, res: ServerResponse) => void;

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

export function createApp({ heimdall }: AppOptions = {}): App {
  const auth = heimdallAuth({ module: "valgrind", ...heimdall });

  /** Everything under /api: a Heimdall session on a plan that includes Valgrind, then the route. */
  function api(req: IncomingMessage, res: ServerResponse, path: string) {
    void auth.sameOriginWrites(req, res, () => {
      void auth.requireUser(req, res, () => {
        // Who is signed in: their name, plan and where to manage their account.
        if (path === "/api/me" && (req.method === "GET" || req.method === "HEAD")) return auth.me(req, res);
        json(res, 404, { error: "Not found" });
      });
    });
  }

  return (req, res) => {
    const path = new URL(req.url ?? "/", "http://valgrind").pathname;
    // Liveness check for the installer and monitoring. Every module answers it.
    if (path === "/healthz") {
      res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
      return void res.end("ok");
    }
    if (path === "/api" || path.startsWith("/api/")) return api(req, res, path);
    json(res, 404, { error: "Not found" });
  };
}
