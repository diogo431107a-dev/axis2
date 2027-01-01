// Limits on how often something may happen per key (a client IP, an email address), kept in
// memory: a restart forgets them.
import { isIP } from "node:net";

/**
 * What a client's IP address counts as for the limits. IPv6 gives a home or a server at least a
 * /64, billions of billions of addresses, so the whole /64 counts as one client.
 */
export function clientKey(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1]!;
  if (isIP(ip) !== 6) return ip;
  const [head = "", tail] = ip.toLowerCase().split("%")[0]!.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    // A trailing IPv4 part ("1.2.3.4") fills two groups.
    const after = tail ? tail.split(":").reduce((n, g) => n + (g.includes(".") ? 2 : 1), 0) : 0;
    const zeros = 8 - groups.length - after;
    for (let n = 0; n < zeros; n++) groups.push("0");
    groups.push(...(tail ? tail.split(":") : []));
  }
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

export class Limiter {
  private readonly entries = new Map<string, { count: number; resetAt: number }>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly lockMs: number;
  private readonly clock: () => number;

  /**
   * `limit` events per `windowMs`. Reaching the limit blocks the key for `lockMs` from that
   * moment (default: the window).
   */
  constructor(limit: number, windowMs: number, lockMs: number = windowMs, clock: () => number = Date.now) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.lockMs = lockMs;
    this.clock = clock;
  }

  /** Milliseconds until the key may act again, or 0 if it may now. */
  retryAfter(key: string): number {
    const e = this.entries.get(key);
    const now = this.clock();
    if (!e || now >= e.resetAt || e.count < this.limit) return 0;
    return e.resetAt - now;
  }

  /** Counts one event. Returns how many are left before the block, and the block's length if it began. */
  record(key: string): { remaining: number; blockedMs: number } {
    const now = this.clock();
    let e = this.entries.get(key);
    if (!e || now >= e.resetAt) {
      e = { count: 0, resetAt: now + this.windowMs };
      this.entries.set(key, e);
    }
    e.count++;
    if (e.count >= this.limit) {
      e.resetAt = now + this.lockMs;
      return { remaining: 0, blockedMs: this.lockMs };
    }
    return { remaining: this.limit - e.count, blockedMs: 0 };
  }

  clear(key: string): void {
    this.entries.delete(key);
  }

  /** Forgets keys whose window has passed, so memory stays bounded. */
  sweep(): void {
    const now = this.clock();
    for (const [key, e] of this.entries) if (now >= e.resetAt) this.entries.delete(key);
  }
}
