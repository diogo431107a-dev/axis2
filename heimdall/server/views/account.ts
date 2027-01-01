// The account page: name, email, country, currency, password and the devices signed in.
import { html, type Html } from "../html.ts";
import { describeDevice, type Session } from "../sessions.ts";
import { PASSWORD_MIN, type User } from "../users.ts";
import { CURRENCY_LABELS, isCurrency } from "../billing.ts";
import { countryName } from "../countries.ts";
import { alert, countrySelect, currencySelect, layout, time, tip, type PageContext } from "./layout.ts";

type SignedIn = PageContext & { user: User; csrf: string };

export interface AccountMessages {
  notice?: string | undefined;
  /** An error, shown in the section it belongs to. */
  error?: { section: "name" | "email" | "country" | "currency" | "password" | "devices"; message: string } | undefined;
}

export function accountPage(
  ctx: SignedIn,
  current: Session,
  sessions: readonly Session[],
  stoa: boolean,
  m: AccountMessages,
): Html {
  const { user, csrf } = ctx;
  const err = (section: NonNullable<AccountMessages["error"]>["section"]) =>
    m.error?.section === section ? alert(m.error.message) : "";
  const csrfField = html`<input type="hidden" name="csrf" value="${csrf}" />`;
  const others = sessions.filter((s) => s.id !== current.id);
  return layout(
    { ...ctx, current: "account" },
    "Account",
    html`<h1>Account</h1>
      <p class="sub">${user.username} · id <code>${user.id}</code></p>
      ${alert(m.notice, "ok")}

      <section class="card">
        <h2>Name</h2>
        ${err("name")}
        <form method="post" action="/account/name" class="inline">
          ${csrfField}
          <input
            name="name"
            type="text"
            aria-label="Your name"
            autocomplete="name"
            required
            maxlength="60"
            value="${user.name}"
          />
          <button type="submit" class="secondary">Save</button>
        </form>
      </section>

      <section class="card">
        <h2>Email</h2>
        <p>${user.email}</p>
        ${err("email")}
        <details ${m.error?.section === "email" ? html`open` : ""}>
          <summary>Change email</summary>
          <form method="post" action="/account/email">
            ${csrfField}
            <p class="small muted">We send a link to the new address; the change happens when you open it.</p>
            <label for="new-email">New email</label>
            <input id="new-email" name="email" type="email" autocomplete="email" required maxlength="254" />
            <label for="email-password">Your password</label>
            <input id="email-password" name="password" type="password" autocomplete="current-password" required />
            <button type="submit" class="secondary">Send the link</button>
          </form>
        </details>
      </section>

      <section class="card">
        <h2>Country</h2>
        <p class="small muted">${user.country ? countryName(user.country) : "Not given yet"}.</p>
        ${err("country")}
        <form method="post" action="/account/country" class="inline">
          ${csrfField}<input type="hidden" name="back" value="/account" />
          ${countrySelect("country", user.country, "Your country")}
          <button type="submit" class="secondary">Save</button>
        </form>
      </section>

      <section class="card">
        <h2 class="tipped">
          Currency
          ${tip("currency-tip", "the currency", "What you pay for plans in: the currency of your PayPal account, wherever you are.")}
        </h2>
        <p class="small muted">${isCurrency(user.currency) ? CURRENCY_LABELS[user.currency] : "Not chosen yet"}.</p>
        ${err("currency")}
        <form method="post" action="/account/currency" class="inline">
          ${csrfField}<input type="hidden" name="back" value="/account" />
          ${currencySelect("currency", user.currency, "Your currency")}
          <button type="submit" class="secondary">Save</button>
        </form>
      </section>

      <section class="card">
        <h2>Password</h2>
        ${err("password")}
        <form method="post" action="/account/password">
          ${csrfField}
          <input type="text" name="username" value="${user.username}" autocomplete="username" hidden />
          <div class="two">
            <div>
              <label for="current-password">Current password</label>
              <input id="current-password" name="current" type="password" autocomplete="current-password" required />
            </div>
            <div></div>
            <div>
              <label for="new-password">New password</label>
              <input
                id="new-password"
                name="password"
                type="password"
                autocomplete="new-password"
                required
                minlength="${PASSWORD_MIN}"
              />
            </div>
            <div>
              <label for="confirm-password">The same again</label>
              <input id="confirm-password" name="confirm" type="password" autocomplete="new-password" required />
            </div>
          </div>
          <p class="hint">Saving it signs out every other device.</p>
          <button type="submit" class="secondary">Change password</button>
        </form>
      </section>

      <section class="card">
        <h2>Devices</h2>
        ${err("devices")}
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>Device</th>
                <th>IP address</th>
                <th>Signed in</th>
                <th>Last used</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${sessions.map(
                (s) =>
                  html`<tr>
                    <td>
                      ${describeDevice(s.userAgent)}${s.remember ? html` <span class="muted small">(kept signed in)</span>` : ""}
                    </td>
                    <td>${s.ip}</td>
                    <td>${time(s.createdAt)}</td>
                    <td>${s.id === current.id ? html`<strong>This device</strong>` : time(s.lastSeenAt)}</td>
                    <td>
                      ${
                        s.id === current.id
                          ? ""
                          : html`<form method="post" action="/account/sessions/end">
                              ${csrfField}<input type="hidden" name="session" value="${s.id}" />
                              <button type="submit" class="link">Sign out</button>
                            </form>`
                      }
                    </td>
                  </tr>`,
              )}
            </tbody>
          </table>
        </div>
        ${
          others.length > 0
            ? html`<form method="post" action="/account/sessions/end-others" class="actions">
                ${csrfField}<button type="submit" class="secondary">Sign out every other device</button>
              </form>`
            : ""
        }
      </section>

      ${
        stoa
          ? html`<section class="card">
              <h2>Stoa</h2>
              <p class="small muted">
                Heimdall keeps what you answered in Stoa, except about your health and orgasms, which is never kept.
              </p>
              <form method="post" action="/stoa/forget" class="actions">
                ${csrfField}
                <a class="button secondary" href="/stoa?change=1">Change my answers for Stoa</a>
                <button type="submit" class="secondary">Forget my answers</button>
              </form>
            </section>`
          : ""
      }`,
  );
}
