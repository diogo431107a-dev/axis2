// Starting on demand, as Jörmungandr does (copied from it). On the server systemd listens on
// Valgrind's port (axis2-valgrind.socket) and starts the service at the first request, handing it
// the listening socket as file descriptor 3. The service then stops itself once nobody has used it for IDLE_MINUTES, and
// systemd keeps listening for the next visit. In development there is no socket: it listens on
// PORT and never stops on its own.
import type { Server } from "node:http";

/** The first file descriptor systemd hands over (SD_LISTEN_FDS_START). */
const SYSTEMD_FD = 3;

/** Where to listen: the socket systemd handed over, or HOST:PORT. */
export function listenTarget(env: NodeJS.ProcessEnv = process.env): { fd: number } | { host: string; port: number } {
  if (env.LISTEN_FDS === "1" && (!env.LISTEN_PID || env.LISTEN_PID === String(process.pid))) {
    return { fd: SYSTEMD_FD };
  }
  return { host: env.HOST ?? "127.0.0.1", port: Number(env.PORT ?? 4019) };
}

export interface IdleOptions {
  /** How long without a request before stopping. */
  idleMs: number;
  /** Work that must finish first, such as a picture being made. While it says true, nothing stops. */
  busy?: () => boolean;
  /** Called once the server has stopped taking requests: close the database, then exit. */
  onIdle: () => void;
  /** How often to look. */
  checkMs?: number;
  /** The time, for tests. */
  now?: () => number;
}

/**
 * Stops `server` once it has answered nothing for `idleMs` and is answering nothing now. Returns
 * a function that cancels it.
 */
export function stopWhenIdle(server: Server, options: IdleOptions): () => void {
  const now = options.now ?? Date.now;
  let last = now();
  let open = 0;
  // A connection counts from the moment it opens, before its request has arrived.
  server.on("connection", () => {
    last = now();
  });
  server.on("request", (_req, res) => {
    open++;
    last = now();
    res.once("close", () => {
      open--;
      last = now();
    });
  });
  const timer = setInterval(
    () => {
      if (open > 0 || options.busy?.() || now() - last < options.idleMs) return;
      clearInterval(timer);
      // Requests that arrive from here on wait in systemd's socket for the next start.
      server.close();
      server.closeIdleConnections();
      options.onIdle();
    },
    options.checkMs ?? Math.min(60_000, Math.max(1_000, options.idleMs / 4)),
  );
  timer.unref();
  return () => clearInterval(timer);
}
