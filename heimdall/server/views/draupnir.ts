// Draupnir: Odin's ring, which drops eight rings like itself every ninth night. Here, where a plan is
// paid for, month after month.
import {
  GRACE_DAYS,
  PAID_TIERS,
  PAY_AHEAD_AFTER_DAY,
  PRICES,
  addMonths,
  type Currency,
  deadline,
  money,
  monthDay,
  monthName,
  type Payment,
  type PlanStatus,
  type Quote,
} from "../billing.ts";
import { html, type Html } from "../html.ts";
import type { ModuleEntry } from "../modules.ts";
import { TIER_LABELS, canOpen, type Tier } from "../tiers.ts";
import type { User } from "../users.ts";
import { alert, countrySelect, currencySelect, layout, time, type PageContext } from "./layout.ts";

type SignedIn = PageContext & { user: User; csrf: string };

/** One line on what is paid and until when, for Home and Draupnir. Empty when nothing is paid now or ahead. */
export function paidLine(s: PlanStatus): Html {
  if (s.latest && s.latest.month >= s.today.month) {
    const next = addMonths(s.latest.month, 1);
    return html`${TIER_LABELS[s.latest.tier]} is paid through ${monthName(s.latest.month)}. Pay
    ${monthName(next)} by ${deadline(next)} to keep it.`;
  }
  if (s.inGrace && s.paidTier) {
    return html`${monthName(s.today.month)} isn't paid yet. You keep ${TIER_LABELS[s.paidTier]} until the end of
    ${deadline(s.today.month)}.`;
  }
  return html``;
}

export interface DraupnirOptions {
  status: PlanStatus;
  /** The plan an admin gave this user (users.tier). */
  granted: Tier;
  /** The currency the user chose to pay in; null until they choose (or while their country is missing). */
  currency: Currency | null;
  /** What paying for each tier would cost now; null without a currency. */
  quotes: Record<(typeof PAID_TIERS)[number], Quote> | null;
  modules: ReadonlyMap<string, ModuleEntry>;
  history: readonly Payment[];
  paymentsOpen: boolean;
  supportEmail: string;
  timeZone: string;
  christmas: boolean;
  notice?: string | undefined;
  error?: string | undefined;
}

const STATUS_LABELS: Readonly<Record<Payment["status"], string>> = {
  pending: "Waiting for PayPal",
  captured: "Paid",
  expired: "Not finished",
  failed: "Didn't go through",
};

function quoteLines(q: Quote): Html {
  return html`<ul class="small muted">
    ${q.lines.map(
      (l) =>
        html`<li>
          ${monthName(l.month)}: ${money(l.cents, q.currency)}${l.from ? ` (the difference from ${TIER_LABELS[l.from]})` : ""}
        </li>`,
    )}
  </ul>`;
}

export function draupnirPage(ctx: SignedIn, o: DraupnirOptions): Html {
  const { user, csrf } = ctx;
  const s = o.status;
  const opens = (t: Tier) =>
    [...o.modules.values()].filter((m) => m.tier === t).sort((a, b) => a.name.localeCompare(b.name));
  const next = addMonths(s.today.month, 1);

  const card = (currency: Currency, quotes: NonNullable<DraupnirOptions["quotes"]>, t: (typeof PAID_TIERS)[number]) => {
    const list = opens(t);
    const q = quotes[t];
    let action: Html;
    if (o.granted === "admin") action = html``;
    else if (canOpen(o.granted, t)) {
      action = html`<p class="small muted">Included in the plan an admin gave you.</p>`;
    } else if (q.cents === 0) {
      action = html`<p class="small muted">
        Paid for ${monthName(s.today.month)}.${
          s.today.day <= PAY_AHEAD_AFTER_DAY
            ? ` From ${monthDay(s.today.month, PAY_AHEAD_AFTER_DAY + 1)} you can pay ${monthName(next)}.`
            : ""
        }
      </p>`;
    } else if (!o.paymentsOpen) {
      action = html``;
    } else {
      action = html`<form method="post" action="/draupnir/pay">
        <input type="hidden" name="csrf" value="${csrf}" />
        <input type="hidden" name="tier" value="${t}" />
        <input type="hidden" name="cents" value="${String(q.cents)}" />
        <input type="hidden" name="currency" value="${q.currency}" />
        ${quoteLines(q)}
        <button type="submit" class="wide">Pay ${money(q.cents, q.currency)} with PayPal</button>
      </form>`;
    }
    const isCurrent = user.tier === t;
    return html`<div class="card">
      <h2>${TIER_LABELS[t]} ${isCurrent ? html`<span class="badge">Your plan</span>` : ""}</h2>
      <p><strong>${money(PRICES[currency][t], currency)}</strong> <span class="muted">a month</span></p>
      <p class="muted small">Everything in the plans below it${list.length > 0 ? ", and:" : "."}</p>
      ${
        list.length > 0
          ? html`<ul>
              ${list.map((m) => html`<li><strong>${m.name}</strong> — ${m.what}</li>`)}
            </ul>`
          : ""
      }
      ${action}
    </div>`;
  };

  return layout(
    { ...ctx, current: "draupnir" },
    "Draupnir",
    html`<h1>Draupnir</h1>
      <p class="sub">
        Odin's ring drops eight rings like itself every ninth night. Yours is simpler: your plan, paid month by month.
      </p>
      ${alert(o.notice, "ok")} ${alert(o.error)}
      ${
        s.inGrace && s.paidTier && user.grantedTier
          ? alert(
              `${monthName(s.today.month)} isn't paid yet. You keep ${TIER_LABELS[s.paidTier]} until the end of ${deadline(s.today.month)}; after that you're on ${TIER_LABELS[o.granted]} until you pay. Nothing you keep in the modules is deleted.`,
              "info",
            )
          : ""
      }
      <div class="card">
        <dl class="facts">
          <dt>Plan</dt>
          <dd>
            <span class="badge">${TIER_LABELS[user.tier]}</span>
            ${user.grantedTier ? html` <span class="muted small">(paid)</span>` : ""}
          </dd>
          ${
            s.latest
              ? html`<dt>Paid</dt>
                  <dd>
                    ${
                      s.latest.month >= s.today.month
                        ? paidLine(s)
                        : html`Last paid: ${TIER_LABELS[s.latest.tier]} for ${monthName(s.latest.month)}.`
                    }
                  </dd>`
              : ""
          }
        </dl>
      </div>
      ${
        o.granted === "admin"
          ? html`<div class="card">As an admin you have every module. There is nothing to pay.</div>`
          : html`${
              o.paymentsOpen
                ? ""
                : html`<div class="card">
                    Payments aren't open yet. To change your plan, write to
                    <a href="mailto:${o.supportEmail}">${o.supportEmail}</a> from your account's email address.
                  </div>`
            }
              ${
                !user.country
                  ? html`<form class="card" method="post" action="/account/country">
                      <h2>Your country</h2>
                      <p class="small muted">Every account has one. You can change it later on the Account page.</p>
                      <input type="hidden" name="csrf" value="${csrf}" />
                      <input type="hidden" name="back" value="/draupnir" />
                      ${countrySelect("country", null)}
                      <button type="submit">Save</button>
                    </form>`
                  : o.currency && o.quotes
                    ? html`<form method="post" action="/account/currency" class="inline small">
                          <input type="hidden" name="csrf" value="${csrf}" />
                          <input type="hidden" name="back" value="/draupnir" />
                          <span class="muted">Prices in</span>
                          ${currencySelect("currency", o.currency, "Currency")}
                          <button type="submit" class="secondary">Change</button>
                        </form>
                        <div class="grid">${PAID_TIERS.map((t) => card(o.currency!, o.quotes!, t))}</div>`
                    : html`<form class="card" method="post" action="/account/currency">
                        <h2>Which currency do you pay in?</h2>
                        <p class="small muted">
                          Choose the currency your PayPal account pays in, wherever you are. A Brazilian PayPal account
                          pays only in reais. You can change it at any time.
                        </p>
                        <input type="hidden" name="csrf" value="${csrf}" />
                        <input type="hidden" name="back" value="/draupnir" />
                        ${currencySelect("currency", null)}
                        <button type="submit">Save and see the prices</button>
                      </form>`
              }`
      }
      <div class="card gap">
        <h2>How it works</h2>
        <ul>
          <li>Each payment covers a calendar month. One made after the ${PAY_AHEAD_AFTER_DAY}th covers the next month too.</li>
          <li>Moving up costs only the difference, for the months already paid. Nothing is refunded when moving down: just choose the lower plan when you pay the next month.</li>
          <li>
            A month's plan lasts until the end of the ${GRACE_DAYS}th of the next month (${o.timeZone}). If the next
            month isn't paid by then, you're back on ${TIER_LABELS[o.granted === "admin" ? "free" : o.granted]}
            automatically.
          </li>
          <li>
            Nothing is deleted when a plan ends: the modules keep your data, and it is there again as soon as you pay.
          </li>
          <li>
            Prices are R$ 30, 60 and 90 in reais, or US$ 5, 10 and 15 in US dollars: choose the currency your PayPal
            account pays in. They are paid through PayPal, and nothing is ever charged without you pressing Pay.
          </li>
        </ul>
      </div>
      ${
        o.history.length > 0
          ? html`<div class="card scroll">
              <h2>Your payments</h2>
              <table>
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Plan</th>
                    <th>Months</th>
                    <th>Amount</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  ${o.history.map(
                    (p) =>
                      html`<tr>
                        <td>${time(p.capturedAt ?? p.createdAt)}</td>
                        <td>${TIER_LABELS[p.tier]}</td>
                        <td>${p.months.map(monthName).join(", ")}</td>
                        <td>${money(p.cents, p.currency)}</td>
                        <td class="${p.status === "captured" ? "" : "muted"}">${STATUS_LABELS[p.status]}</td>
                      </tr>`,
                  )}
                </tbody>
              </table>
            </div>`
          : ""
      }`,
    { look: o.christmas ? "christmas" : "bifrost" },
  );
}
