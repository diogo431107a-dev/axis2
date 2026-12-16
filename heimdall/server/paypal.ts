// PayPal, through its REST API (Orders v2): Heimdall makes an order, sends the browser to PayPal to
// approve it, and captures it when the browser comes back (or the sweep finds it approved). No PayPal
// script runs in our pages and no webhook is needed, so it works on localhost too.
//
// The settings are in /etc/axis2/heimdall-paypal.secret, which systemd hands to the service as the
// credential "paypal": key=value lines `mode` (sandbox or live), `client_id` and `client_secret`.
// In development they come from PAYPAL_MODE, PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET instead.
// Without them, payments are off.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export type PayPalMode = "sandbox" | "live";

export interface PayPalSettings {
  mode: PayPalMode;
  clientId: string;
  clientSecret: string;
}

export interface OrderRequest {
  /** Our payment's id, kept by PayPal as the order's custom_id. */
  paymentId: string;
  cents: number;
  /** ISO code, e.g. BRL. */
  currency: string;
  description: string;
  returnUrl: string;
  cancelUrl: string;
}

/** Where an order stands after asking PayPal to capture it. */
export type CaptureResult =
  | { state: "completed"; cents: number; currency: string }
  /** The buyer hasn't approved it (yet), or PayPal is still clearing the money. */
  | { state: "waiting"; for: "approval" | "clearing" }
  | { state: "failed"; reason: string };

export interface PayPal {
  /** PayPal's site, where the browser goes to approve: Draupnir's forms may lead there. */
  readonly webOrigin: string;
  createOrder(o: OrderRequest): Promise<{ id: string; approveUrl: string }>;
  /** Captures an approved order. Asking again, for one already captured, gives the same answer. */
  capture(orderId: string, paymentId: string): Promise<CaptureResult>;
  /** Where an order stands, without capturing it. */
  order(orderId: string): Promise<CaptureResult>;
}

export class PayPalError extends Error {}

/** Reads the settings file: null when it is empty (payments off), a message when it is wrong. */
export function parsePayPalSettings(text: string): PayPalSettings | null | { error: string } {
  const values = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) return { error: `A line without "=": ${trimmed.slice(0, 20)}…` };
    values.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
  }
  if (values.size === 0) return null;
  const mode = values.get("mode");
  const clientId = values.get("client_id") ?? "";
  const clientSecret = values.get("client_secret") ?? "";
  if (mode !== "sandbox" && mode !== "live") return { error: "mode must be sandbox or live" };
  if (!clientId || !clientSecret) return { error: "client_id and client_secret are both needed" };
  return { mode, clientId, clientSecret };
}

const API = { sandbox: "https://api-m.sandbox.paypal.com", live: "https://api-m.paypal.com" } as const;
const WEB = { sandbox: "https://www.sandbox.paypal.com", live: "https://www.paypal.com" } as const;

type Json = Record<string, unknown>;

const cents = (value: unknown): number => Math.round(Number(value) * 100);

/** The first capture of an order's response, if it has one. */
function firstCapture(order: Json): Json | undefined {
  const units = order.purchase_units as Json[] | undefined;
  const payments = units?.[0]?.payments as Json | undefined;
  return (payments?.captures as Json[] | undefined)?.[0];
}

/** What an order (from capturing or reading it) says about the money. */
export function readOrder(order: Json): CaptureResult {
  const capture = firstCapture(order);
  if (capture) {
    const amount = capture.amount as Json | undefined;
    switch (capture.status) {
      case "COMPLETED":
        return { state: "completed", cents: cents(amount?.value), currency: String(amount?.currency_code ?? "") };
      case "PENDING":
        return { state: "waiting", for: "clearing" };
      default:
        return { state: "failed", reason: `capture ${String(capture.status)}` };
    }
  }
  switch (order.status) {
    case "CREATED":
    case "SAVED":
    case "APPROVED":
    case "PAYER_ACTION_REQUIRED":
      return { state: "waiting", for: "approval" };
    default:
      return { state: "failed", reason: `order ${String(order.status)}` };
  }
}

export function payPalClient(settings: PayPalSettings, fetchImpl: typeof fetch = fetch): PayPal {
  const api = API[settings.mode];
  let token: { value: string; until: number } | null = null;

  async function call(path: string, init: RequestInit): Promise<Response> {
    return fetchImpl(`${api}${path}`, { ...init, signal: AbortSignal.timeout(20_000) });
  }

  async function accessToken(): Promise<string> {
    if (token && Date.now() < token.until) return token.value;
    const basic = Buffer.from(`${settings.clientId}:${settings.clientSecret}`).toString("base64");
    const res = await call("/v1/oauth2/token", {
      method: "POST",
      headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
    });
    if (!res.ok) throw new PayPalError(`PayPal refused the credentials (${res.status})`);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    token = { value: body.access_token, until: Date.now() + (body.expires_in - 60) * 1000 };
    return token.value;
  }

  async function request(method: string, path: string, body?: Json, headers: Record<string, string> = {}) {
    const res = await call(path, {
      method,
      headers: {
        Authorization: `Bearer ${await accessToken()}`,
        "Content-Type": "application/json",
        ...headers,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await res.json().catch(() => ({}))) as Json;
    return { status: res.status, json };
  }

  const issue = (json: Json): string => String((json.details as Json[] | undefined)?.[0]?.issue ?? json.name ?? "");

  return {
    webOrigin: WEB[settings.mode],

    async createOrder(o) {
      const { status, json } = await request(
        "POST",
        "/v2/checkout/orders",
        {
          intent: "CAPTURE",
          purchase_units: [
            {
              custom_id: o.paymentId,
              description: o.description.slice(0, 127),
              amount: { currency_code: o.currency, value: (o.cents / 100).toFixed(2) },
            },
          ],
          payment_source: {
            paypal: {
              experience_context: {
                brand_name: "Axis",
                user_action: "PAY_NOW",
                shipping_preference: "NO_SHIPPING",
                return_url: o.returnUrl,
                cancel_url: o.cancelUrl,
              },
            },
          },
        },
        { "PayPal-Request-Id": `order-${o.paymentId}` },
      );
      if (status !== 200 && status !== 201)
        throw new PayPalError(`PayPal didn't make the order (${status} ${issue(json)})`);
      const links = (json.links as { rel: string; href: string }[] | undefined) ?? [];
      const approve = links.find((l) => l.rel === "payer-action") ?? links.find((l) => l.rel === "approve");
      if (typeof json.id !== "string" || !approve?.href.startsWith(`${WEB[settings.mode]}/`)) {
        throw new PayPalError("PayPal's answer has no order or approval link");
      }
      return { id: json.id, approveUrl: approve.href };
    },

    async capture(orderId, paymentId) {
      const path = `/v2/checkout/orders/${encodeURIComponent(orderId)}`;
      const { status, json } = await request("POST", `${path}/capture`, undefined, {
        "PayPal-Request-Id": `capture-${paymentId}`,
      });
      if (status === 200 || status === 201) return readOrder(json);
      const why = issue(json);
      if (status === 422 && why === "ORDER_NOT_APPROVED") return { state: "waiting", for: "approval" };
      if (status === 422 && why === "ORDER_ALREADY_CAPTURED") {
        const read = await request("GET", path);
        if (read.status === 200) return readOrder(read.json);
        throw new PayPalError(`PayPal didn't show the order (${read.status})`);
      }
      if (status === 404 || status === 422) return { state: "failed", reason: why || String(status) };
      throw new PayPalError(`PayPal didn't capture (${status} ${why})`);
    },

    async order(orderId) {
      const { status, json } = await request("GET", `/v2/checkout/orders/${encodeURIComponent(orderId)}`);
      if (status === 200) return readOrder(json);
      if (status === 404) return { state: "failed", reason: issue(json) || "404" };
      throw new PayPalError(`PayPal didn't show the order (${status})`);
    },
  };
}

/**
 * PayPal from the credential "paypal" (/etc/axis2/heimdall-paypal.secret), or in development from
 * PAYPAL_MODE, PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET. Null, with a line in the log, when payments are off.
 */
export function payPalFromEnv(env: NodeJS.ProcessEnv = process.env): PayPal | null {
  let text = "";
  if (env.CREDENTIALS_DIRECTORY) {
    try {
      text = readFileSync(join(env.CREDENTIALS_DIRECTORY, "paypal"), "utf8");
    } catch {
      // no file: payments off
    }
  }
  if (!text.trim() && env.PAYPAL_MODE) {
    text = `mode=${env.PAYPAL_MODE}\nclient_id=${env.PAYPAL_CLIENT_ID ?? ""}\nclient_secret=${env.PAYPAL_CLIENT_SECRET ?? ""}`;
  }
  const settings = parsePayPalSettings(text);
  if (settings === null) {
    console.log("No PayPal settings (/etc/axis2/heimdall-paypal.secret): payments in Draupnir are off.");
    return null;
  }
  if ("error" in settings) {
    console.error(`The PayPal settings are wrong (${settings.error}): payments in Draupnir are off.`);
    return null;
  }
  console.log(
    `Payments in Draupnir are on, with PayPal ${settings.mode === "live" ? "live" : "sandbox (test money)"}.`,
  );
  return payPalClient(settings);
}
