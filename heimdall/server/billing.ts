// Draupnir's rules: what a plan costs, what a payment covers, and which tier a user has paid for.
//
// Plans are paid by calendar month, counted in the billing time zone (BILLING_TIME_ZONE, São Paulo
// by default). A month's tier lasts until the end of the 5th of the next month, so there are five
// days to pay the next one; after that the user is on their own (admin-given) plan again, Free for
// most, and nothing of theirs is deleted. A payment always costs the full month, and one made after
// the 20th covers the next month too. Moving up costs the difference for every month already paid.
// Nothing is charged automatically and nothing is refunded. A payment whose months were paid meanwhile
// (two tabs) is never taken, so nobody pays twice for the same month.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { transaction } from "./db.ts";

export const PAID_TIERS = ["1", "2", "3"] as const;
export type PaidTier = (typeof PAID_TIERS)[number];

/**
 * Plans are paid in reais or US dollars, whichever the user chose: it is the currency of the PayPal
 * account they pay with, which has nothing to do with where they live. (The shop's PayPal account is
 * Brazilian: PayPal refuses dollars from a Brazilian account, and takes reais only from Brazilian ones.)
 */
export const CURRENCIES = ["BRL", "USD"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CURRENCY_LABELS: Readonly<Record<Currency, string>> = {
  BRL: "Brazilian reais (R$)",
  USD: "US dollars (US$)",
};

export function isCurrency(value: unknown): value is Currency {
  return typeof value === "string" && (CURRENCIES as readonly string[]).includes(value);
}

/** Hundredths of the currency a month. */
export const PRICES: Readonly<Record<Currency, Readonly<Record<PaidTier, number>>>> = {
  BRL: { "1": 3000, "2": 6000, "3": 9000 },
  USD: { "1": 500, "2": 1000, "3": 1500 },
};

/** A month's tier lasts until the end of this day of the next month. */
export const GRACE_DAYS = 5;
/** A payment made after this day of the month covers the next month too. */
export const PAY_AHEAD_AFTER_DAY = 20;
export const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

export function isPaidTier(value: unknown): value is PaidTier {
  return typeof value === "string" && (PAID_TIERS as readonly string[]).includes(value);
}

const rank = (tier: PaidTier | null): number => (tier === null ? 0 : Number(tier));

/** A calendar month, "YYYY-MM". */
export type Month = string;

export interface BillingDay {
  month: Month;
  day: number;
}

/** Throws a RangeError if the time zone is unknown. */
export function checkTimeZone(timeZone: string): void {
  new Intl.DateTimeFormat("en", { timeZone });
}

/** The month and day it is at `now` in `timeZone`. */
export function billingDay(now: number, timeZone: string): BillingDay {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(now));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { month: `${part("year")}-${part("month")}`, day: Number(part("day")) };
}

export function addMonths(month: Month, n: number): Month {
  const [y = 0, m = 1] = month.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

// Months and days the suite's way, whatever language the reader uses: YYYY-MM and YYYY-MM-DD.

/** "2026-12". */
export function monthName(month: Month): string {
  return month;
}

/** "2026-12-21". */
export function monthDay(month: Month, day: number): string {
  return `${month}-${String(day).padStart(2, "0")}`;
}

/** "2027-01-05": the last day a month's tier lasts into, for the month before `month`. */
export function deadline(month: Month): string {
  return monthDay(month, GRACE_DAYS);
}

/** "R$ 60,00" the Brazilian way, "US$10.00" the American way. */
export function money(cents: number, currency: string): string {
  if (currency === "BRL") return new Intl.NumberFormat("pt-BR", { style: "currency", currency }).format(cents / 100);
  const amount = new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
  return currency === "USD" ? `US${amount}` : amount;
}

/** How a time zone is named on the pages. */
export function timeZoneLabel(timeZone: string): string {
  return timeZone === DEFAULT_TIME_ZONE ? "Brasília time" : timeZone;
}

export interface QuoteLine {
  month: Month;
  /** The tier already paid for that month, when this is a move up. */
  from: PaidTier | null;
  cents: number;
}

/** What paying for `tier` now would cost, month by month. No lines: nothing to pay. */
export interface Quote {
  tier: PaidTier;
  currency: Currency;
  lines: QuoteLine[];
  cents: number;
}

export interface PlanStatus {
  today: BillingDay;
  /** The tier paid for that is in effect now, or null. */
  paidTier: PaidTier | null;
  thisMonth: PaidTier | null;
  /** True from the 1st to the 5th when this month is unpaid and last month's tier still holds. */
  inGrace: boolean;
  /** The last month paid for, if any. */
  latest: { month: Month; tier: PaidTier } | null;
}

export type PaymentStatus = "pending" | "captured" | "expired" | "failed";

export interface Payment {
  id: string;
  userId: string;
  tier: PaidTier;
  months: Month[];
  cents: number;
  currency: string;
  paypalOrderId: string | null;
  status: PaymentStatus;
  createdAt: number;
  capturedAt: number | null;
}

interface PaymentRow {
  id: string;
  user_id: string;
  tier: PaidTier;
  months: string;
  amount_cents: number;
  currency: string;
  paypal_order_id: string | null;
  status: PaymentStatus;
  created_at: number;
  captured_at: number | null;
}

const toPayment = (r: PaymentRow): Payment => ({
  id: r.id,
  userId: r.user_id,
  tier: r.tier,
  months: JSON.parse(r.months) as Month[],
  cents: r.amount_cents,
  currency: r.currency,
  paypalOrderId: r.paypal_order_id,
  status: r.status,
  createdAt: r.created_at,
  capturedAt: r.captured_at,
});

export class Billing {
  private readonly db: DatabaseSync;
  private readonly clock: () => number;
  readonly timeZone: string;

  constructor(db: DatabaseSync, clock: () => number = Date.now, timeZone: string = DEFAULT_TIME_ZONE) {
    checkTimeZone(timeZone);
    this.db = db;
    this.clock = clock;
    this.timeZone = timeZone;
  }

  today(): BillingDay {
    return billingDay(this.clock(), this.timeZone);
  }

  tierFor(userId: string, month: Month): PaidTier | null {
    const r = this.db.prepare("SELECT tier FROM paid_months WHERE user_id = ? AND month = ?").get(userId, month) as
      { tier: PaidTier } | undefined;
    return r?.tier ?? null;
  }

  /** The tier paid for that holds now: this month's, and through the 5th last month's if it is higher. */
  paidTier(userId: string): PaidTier | null {
    return this.status(userId).paidTier;
  }

  status(userId: string): PlanStatus {
    const today = this.today();
    const thisMonth = this.tierFor(userId, today.month);
    const lastMonth = today.day <= GRACE_DAYS ? this.tierFor(userId, addMonths(today.month, -1)) : null;
    const paidTier = rank(lastMonth) > rank(thisMonth) ? lastMonth : thisMonth;
    const latest = this.db
      .prepare("SELECT month, tier FROM paid_months WHERE user_id = ? ORDER BY month DESC LIMIT 1")
      .get(userId) as { month: Month; tier: PaidTier } | undefined;
    return {
      today,
      paidTier,
      thisMonth,
      inGrace: thisMonth === null && lastMonth !== null,
      latest: latest ? { month: latest.month, tier: latest.tier } : null,
    };
  }

  /** The last month each user paid for, for the admin panel. */
  latestForAll(): Map<string, { month: Month; tier: PaidTier }> {
    const rows = this.db
      .prepare(
        `SELECT user_id, month, tier FROM paid_months p
         WHERE month = (SELECT MAX(month) FROM paid_months q WHERE q.user_id = p.user_id)`,
      )
      .all() as { user_id: string; month: Month; tier: PaidTier }[];
    return new Map(rows.map((r) => [r.user_id, { month: r.month, tier: r.tier }]));
  }

  quote(userId: string, tier: PaidTier, currency: Currency): Quote {
    const prices = PRICES[currency];
    const { month, day } = this.today();
    const months = day > PAY_AHEAD_AFTER_DAY ? [month, addMonths(month, 1)] : [month];
    const lines: QuoteLine[] = [];
    for (const m of months) {
      const from = this.tierFor(userId, m);
      if (rank(from) >= rank(tier)) continue;
      lines.push({ month: m, from, cents: prices[tier] - (from ? prices[from] : 0) });
    }
    return { tier, currency, lines, cents: lines.reduce((sum, l) => sum + l.cents, 0) };
  }

  /**
   * What the payment's months still need, at its tier and in its currency, now. It differs from the
   * payment's amount once another payment for those months went through (a second tab, say): then
   * taking this one would charge twice.
   */
  stillOwed(payment: Payment): number {
    if (!isPaidTier(payment.tier) || !isCurrency(payment.currency)) return -1;
    const prices = PRICES[payment.currency];
    let cents = 0;
    for (const m of payment.months) {
      const from = this.tierFor(payment.userId, m);
      if (rank(from) < rank(payment.tier)) cents += prices[payment.tier] - (from ? prices[from] : 0);
    }
    return cents;
  }

  /** Records a payment about to be made, before PayPal hears of it. */
  start(userId: string, quote: Quote): Payment {
    const payment: Payment = {
      id: randomUUID(),
      userId,
      tier: quote.tier,
      months: quote.lines.map((l) => l.month),
      cents: quote.cents,
      currency: quote.currency,
      paypalOrderId: null,
      status: "pending",
      createdAt: this.clock(),
      capturedAt: null,
    };
    this.db
      .prepare(
        `INSERT INTO payments (id, user_id, tier, months, amount_cents, currency, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
      )
      .run(
        payment.id,
        userId,
        payment.tier,
        JSON.stringify(payment.months),
        payment.cents,
        payment.currency,
        payment.createdAt,
      );
    return payment;
  }

  attachOrder(paymentId: string, orderId: string): void {
    this.db.prepare("UPDATE payments SET paypal_order_id = ? WHERE id = ?").run(orderId, paymentId);
  }

  byId(id: string): Payment | null {
    const r = this.db.prepare("SELECT * FROM payments WHERE id = ?").get(id) as PaymentRow | undefined;
    return r ? toPayment(r) : null;
  }

  byOrder(orderId: string): Payment | null {
    if (!orderId) return null;
    const r = this.db.prepare("SELECT * FROM payments WHERE paypal_order_id = ?").get(orderId) as
      PaymentRow | undefined;
    return r ? toPayment(r) : null;
  }

  /** Ends a pending payment without money: expired or failed. False if it wasn't pending any more. */
  end(paymentId: string, status: "expired" | "failed"): boolean {
    const r = this.db
      .prepare("UPDATE payments SET status = ? WHERE id = ? AND status = 'pending' RETURNING id")
      .get(status, paymentId);
    return r !== undefined;
  }

  /**
   * Marks a payment captured and gives its months their tier (keeping a higher one already paid).
   * False if it was already settled, so a payment never counts twice.
   */
  record(paymentId: string): boolean {
    return transaction(this.db, () => {
      const r = this.db
        .prepare(
          "UPDATE payments SET status = 'captured', captured_at = ? WHERE id = ? AND status = 'pending' RETURNING *",
        )
        .get(this.clock(), paymentId) as PaymentRow | undefined;
      if (!r) return false;
      const p = toPayment(r);
      const insert = this.db.prepare(
        `INSERT INTO paid_months (user_id, month, tier)
         SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM users WHERE id = ?1)
         ON CONFLICT (user_id, month) DO UPDATE SET tier = MAX(paid_months.tier, excluded.tier)`,
      );
      for (const month of p.months) insert.run(p.userId, month, p.tier);
      return true;
    });
  }

  /** Payments PayPal may still be working on: an order made, not yet settled. */
  pending(): Payment[] {
    return (
      this.db
        .prepare("SELECT * FROM payments WHERE status = 'pending' AND paypal_order_id IS NOT NULL ORDER BY created_at")
        .all() as unknown as PaymentRow[]
    ).map(toPayment);
  }

  /** Payments that never got a PayPal order (it didn't answer) are failed after `ms`. */
  failOrderless(ms: number): number {
    const r = this.db
      .prepare(
        "UPDATE payments SET status = 'failed' WHERE status = 'pending' AND paypal_order_id IS NULL AND created_at < ?",
      )
      .run(this.clock() - ms);
    return Number(r.changes);
  }

  /** A user's payments, newest first, without those that never reached PayPal. */
  history(userId: string, limit = 24): Payment[] {
    return (
      this.db
        .prepare(
          `SELECT * FROM payments WHERE user_id = ? AND paypal_order_id IS NOT NULL
           ORDER BY created_at DESC LIMIT ?`,
        )
        .all(userId, limit) as unknown as PaymentRow[]
    ).map(toPayment);
  }
}
