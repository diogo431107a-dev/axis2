// Runs Heimdall on a random port with a throwaway database, a fake clock and a mailbox in memory,
// and a small browser that keeps cookies, for the tests.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";
import { Settings } from "./settings.ts";
import { MemoryMailer } from "./mail.ts";
import type { ModuleEntry } from "./modules.ts";
import { hashPassword, setPasswordCostForTests } from "./password.ts";
import type { CaptureResult, OrderRequest, PayPal } from "./paypal.ts";
import type { Tier } from "./tiers.ts";

setPasswordCostForTests(1024);

export const MODULES: ModuleEntry[] = [
  { key: "editor", name: "Editor", what: "Text editor", about: "", url: "http://editor.test", tier: "free" },
  { key: "maps", name: "Maps", what: "Another free thing", about: "", url: "http://maps.test", tier: "free" },
  { key: "studio", name: "Studio", what: "Tier 2 thing", about: "", url: "http://studio.test", tier: "2" },
  { key: "secret", name: "Secret", what: "Admin thing", about: "", url: "http://secret.test", tier: "admin" },
];

/** PayPal in memory: orders are approved by the test, the way a buyer would on PayPal's site. */
export class FakePayPal implements PayPal {
  readonly webOrigin = "https://www.sandbox.paypal.com";
  readonly orders = new Map<string, OrderRequest & { approved: boolean; captured: boolean; takeCents?: number }>();
  /** PayPal can't be reached. */
  down = false;
  /** How long a capture takes, in real milliseconds: lets two of them overlap. */
  captureDelay = 0;
  private next = 1;

  async createOrder(o: OrderRequest): Promise<{ id: string; approveUrl: string }> {
    if (this.down) throw new Error("PayPal is down");
    const id = `ORDER${this.next++}`;
    this.orders.set(id, { ...o, approved: false, captured: false });
    return { id, approveUrl: `${this.webOrigin}/checkoutnow?token=${id}` };
  }

  /** The buyer approves on PayPal's site; `takeCents` makes PayPal take another amount. */
  approve(id: string, takeCents?: number): void {
    const o = this.orders.get(id);
    if (!o) throw new Error(`No order ${id}`);
    o.approved = true;
    if (takeCents !== undefined) o.takeCents = takeCents;
  }

  async capture(orderId: string): Promise<CaptureResult> {
    if (this.captureDelay > 0) await new Promise((resolve) => setTimeout(resolve, this.captureDelay));
    if (this.down) throw new Error("PayPal is down");
    const o = this.orders.get(orderId);
    if (!o) return { state: "failed", reason: "RESOURCE_NOT_FOUND" };
    if (!o.approved) return { state: "waiting", for: "approval" };
    o.captured = true;
    return { state: "completed", cents: o.takeCents ?? o.cents, currency: o.currency };
  }

  async order(orderId: string): Promise<CaptureResult> {
    if (this.down) throw new Error("PayPal is down");
    const o = this.orders.get(orderId);
    if (!o) return { state: "failed", reason: "RESOURCE_NOT_FOUND" };
    if (o.captured) return { state: "completed", cents: o.takeCents ?? o.cents, currency: o.currency };
    return { state: "waiting", for: "approval" };
  }
}

export interface Reply {
  status: number;
  location: string | null;
  text: string;
  headers: Headers;
}

export class Browser {
  readonly cookies = new Map<string, string>();
  private readonly base: string;
  /** The Origin header sent with forms. A page on another site would send its own. */
  origin: string;

  constructor(base: string) {
    this.base = base;
    this.origin = base;
  }

  private async request(path: string, init: RequestInit): Promise<Reply> {
    const res = await fetch(new URL(path, this.base), {
      ...init,
      redirect: "manual",
      headers: { ...init.headers, cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") },
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair = "", ...attrs] = c.split(";");
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!value || attrs.some((a) => a.trim().toLowerCase() === "max-age=0")) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return { status: res.status, location: res.headers.get("location"), text: await res.text(), headers: res.headers };
  }

  get(path: string, headers: Record<string, string> = {}): Promise<Reply> {
    return this.request(path, { method: "GET", headers });
  }

  post(path: string, fields: Record<string, string>, headers: Record<string, string> = {}): Promise<Reply> {
    return this.request(path, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", origin: this.origin, ...headers },
      body: new URLSearchParams(fields).toString(),
    });
  }

  /** The CSRF token on a page this browser opened while signed in. */
  async csrf(path = "/"): Promise<string> {
    const { text } = await this.get(path);
    const m = /name="csrf" value="([^"]+)"/.exec(text);
    if (!m) throw new Error(`No CSRF token on ${path}`);
    return m[1]!;
  }

  async signIn(login: string, password: string, remember = false): Promise<Reply> {
    return this.post("/login", { login, password, ...(remember ? { remember: "1" } : {}) });
  }
}

export interface TestApp {
  url: string;
  app: ReturnType<typeof createApp>;
  mailer: MemoryMailer;
  db: ReturnType<typeof openDb>;
  /** Moves the fake clock forward. */
  advance(ms: number): void;
  /** Sets the fake clock. */
  setTime(ms: number): void;
  /** PayPal, when the app was started with it. */
  paypal: FakePayPal | null;
  browser(): Browser;
  /**
   * A confirmed account, made directly in the database. It lives in Brazil and pays in reais unless
   * told otherwise (null: not given).
   */
  makeUser(
    username: string,
    password: string,
    tier?: Tier,
    email?: string,
    country?: string | null,
    currency?: string | null,
  ): Promise<string>;
  close(): Promise<void>;
}

/**
 * A Heimdall on a throwaway database. Registration is open, as most tests need it; pass
 * { registration: "closed" } for the state a fresh install starts in.
 */
export async function startApp(
  modules: ModuleEntry[] = MODULES,
  o: { registration?: "open" | "closed"; paypal?: boolean } = {},
): Promise<TestApp> {
  const paypal = o.paypal ? new FakePayPal() : null;
  let now = Date.UTC(2026, 11, 5, 12);
  const clock = () => now;
  const db = openDb(":memory:");
  if ((o.registration ?? "open") === "open") new Settings(db).setRegistrationOpen(true);
  const mailer = new MemoryMailer();
  let app!: ReturnType<typeof createApp>;
  const server: Server = createServer((req, res) => {
    app.handle(req, res).catch((err: unknown) => {
      console.error(err);
      if (!res.headersSent) res.writeHead(500);
      res.end("error");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  app = createApp({
    db,
    publicUrl: url,
    cookieSecure: false,
    trustProxy: false,
    modules: new Map(modules.map((m) => [m.key, m])),
    mailer,
    supportEmail: "axis@example.com",
    paypal,
    clock,
  });
  return {
    url,
    app,
    mailer,
    db,
    advance: (ms) => {
      now += ms;
    },
    setTime: (ms) => {
      now = ms;
    },
    paypal,
    browser: () => new Browser(url),
    makeUser: async (
      username,
      password,
      tier = "free",
      email = `${username}@example.com`,
      country = "BR",
      currency = "BRL",
    ) =>
      app.users.create({
        username,
        name: username.charAt(0).toUpperCase() + username.slice(1),
        email,
        passwordHash: await hashPassword(password),
        tier,
        confirmed: true,
        country,
        currency,
      }).id,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/** The link in the last mail sent to `to`. */
export function linkIn(mailer: MemoryMailer, to: string): URL {
  const mail = mailer.last(to);
  if (!mail) throw new Error(`No mail to ${to}`);
  const m = /(https?:\/\/\S+)/.exec(mail.text);
  if (!m) throw new Error(`No link in "${mail.subject}"`);
  return new URL(m[1]!);
}
