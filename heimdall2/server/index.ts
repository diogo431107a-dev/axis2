// Starts Heimdall 2 with the settings from the environment (see the README's Configuration).
import { createServer } from "node:http";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";
import { mailerFromEnv } from "./mail.ts";
import { loadModules } from "./modules.ts";
import { payPalFromEnv } from "./paypal.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4000);
const PUBLIC_URL = process.env.PUBLIC_URL ?? `http://${HOST}:${PORT}`;

const modules = loadModules(process.env.MODULES_DIR ?? "/etc/axis2/modules.d");
const app = createApp({
  db: openDb(),
  publicUrl: PUBLIC_URL,
  cookieDomain: process.env.COOKIE_DOMAIN?.trim() || undefined,
  cookieSecure: process.env.COOKIE_SECURE === "1",
  trustProxy: process.env.TRUST_PROXY === "1",
  modules,
  mailer: mailerFromEnv(),
  supportEmail: process.env.SUPPORT_EMAIL ?? "axis@gansoazul.com.br",
  paypal: payPalFromEnv(),
  billingTimeZone: process.env.BILLING_TIME_ZONE?.trim() || undefined,
});

const server = createServer((req, res) => {
  app.handle(req, res).catch((err: unknown) => {
    console.error("Request failed:", err);
    if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Internal server error");
  });
});

app.sweep();
setInterval(() => app.sweep(), 10 * 60_000).unref();

server.listen(PORT, HOST, () => {
  console.log(`Heimdall 2 listening on http://${HOST}:${PORT}, public address ${PUBLIC_URL}`);
  console.log(modules.size > 0 ? `Modules: ${[...modules.keys()].join(", ")}` : "No modules installed yet.");
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
