// The admin panel: every user, and what an admin may change about them.
import { monthName, type Month, type PaidTier } from "../billing.ts";
import { countryName } from "../countries.ts";
import { html, type Html } from "../html.ts";
import { PUBLIC_TIERS, TIER_LABELS } from "../tiers.ts";
import type { User, UserListEntry } from "../users.ts";
import { alert, countrySelect, layout, time, type PageContext } from "./layout.ts";

type SignedIn = PageContext & { user: User; csrf: string };

export interface AuditEntry {
  at: number;
  actor: string;
  action: string;
  target: string;
  detail: string;
}

/** The password prompt before the panel opens. */
export function sudoPage(ctx: SignedIn, error?: string): Html {
  return layout(
    { ...ctx, current: "admin" },
    "Admin panel",
    html`<h1>Admin panel</h1>
      <p class="sub">Enter your password again. The panel then stays open for 15 minutes.</p>
      ${alert(error)}
      <form class="card" method="post" action="/admin/sudo">
        <input type="hidden" name="csrf" value="${ctx.csrf}" />
        <input type="text" name="username" value="${ctx.user.username}" autocomplete="username" hidden />
        <label for="password">Password</label>
        <input id="password" name="password" type="password" autocomplete="current-password" required autofocus />
        <button type="submit" class="wide">Open the panel</button>
      </form>`,
    { narrow: true },
  );
}

export interface NewUserValues {
  username?: string;
  name?: string;
  email?: string;
  tier?: string;
  country?: string;
}

export function adminPage(
  ctx: SignedIn,
  o: {
    users: readonly UserListEntry[];
    search: string;
    audit: readonly AuditEntry[];
    registrationOpen: boolean;
    /** The last month each user paid for in Draupnir. */
    paid: ReadonlyMap<string, { month: Month; tier: PaidTier }>;
    notice?: string | undefined;
    error?: string | undefined;
    values?: NewUserValues | undefined;
  },
): Html {
  const { csrf, user: me } = ctx;
  const csrfField = html`<input type="hidden" name="csrf" value="${csrf}" />`;
  const v = o.values ?? {};
  const tierOptions = (selected: string) =>
    PUBLIC_TIERS.map(
      (t) => html`<option value="${t}" ${t === selected ? html`selected` : ""}>${TIER_LABELS[t]}</option>`,
    );

  const paidNote = (id: string) => {
    const p = o.paid.get(id);
    return p
      ? html`<br /><span class="muted small">Paid ${TIER_LABELS[p.tier]} through ${monthName(p.month)}</span>`
      : "";
  };

  const row = (u: UserListEntry) => {
    const isAdmin = u.tier === "admin";
    const userField = html`<input type="hidden" name="user" value="${u.id}" />`;
    return html`<tr>
      <td><strong>${u.username}</strong><br /><span class="muted">${u.name}</span></td>
      <td>
        ${u.email}${u.emailConfirmedAt === null ? html`<br /><span class="muted small">not confirmed</span>` : ""}
        ${u.country ? html`<br /><span class="muted small">${countryName(u.country)}</span>` : ""}
      </td>
      <td>
        ${
          isAdmin
            ? html`<span class="badge">Admin</span>`
            : html`<form method="post" action="/admin/users/tier" class="row-actions">
                ${csrfField}${userField}
                <select name="tier" aria-label="Plan of ${u.username}">
                  ${tierOptions(u.tier)}
                </select>
                <button type="submit" class="secondary">Set</button>
              </form>`
        }
        ${paidNote(u.id)}
      </td>
      <td>${time(u.createdAt)}</td>
      <td>${time(u.lastSeenAt)}</td>
      <td>
        <div class="row-actions">
          <form method="post" action="/admin/users/sign-out">
            ${csrfField}${userField}<button type="submit" class="secondary">Sign out everywhere</button>
          </form>
          <form method="post" action="/admin/users/reset">
            ${csrfField}${userField}<button type="submit" class="secondary">Send password link</button>
          </form>
          ${
            isAdmin || u.id === me.id
              ? ""
              : html`<details>
                  <summary>Delete…</summary>
                  <form method="post" action="/admin/users/delete" class="row-actions">
                    ${csrfField}${userField}
                    <input
                      name="confirm"
                      type="text"
                      placeholder="type ${u.username}"
                      aria-label="Type ${u.username} to confirm"
                      autocomplete="off"
                      required
                    />
                    <button type="submit" class="danger">Delete for good</button>
                  </form>
                  <p class="small muted">Every app deletes this user's data too. There is no undo.</p>
                </details>`
          }
        </div>
      </td>
    </tr>`;
  };

  return layout(
    { ...ctx, current: "admin" },
    "Admin panel",
    html`<h1>Admin panel</h1>
      <p class="sub">
        ${o.users.length} user${o.users.length === 1 ? "" : "s"}${o.search ? html` matching “${o.search}”` : ""}.
      </p>
      ${alert(o.notice, "ok")} ${alert(o.error)}

      <section class="card">
        <form method="post" action="/admin/registration" class="inline">
          ${csrfField}<input type="hidden" name="open" value="${o.registrationOpen ? "0" : "1"}" />
          <p>
            ${
              o.registrationOpen
                ? html`Registration is <strong>open</strong>: anyone can create a Free account.`
                : html`Registration is <strong>closed</strong>: only admins can create accounts.`
            }
          </p>
          <button type="submit" class="secondary">
            ${o.registrationOpen ? "Close registration" : "Open registration"}
          </button>
        </form>
      </section>

      <section class="card">
        <form method="get" action="/admin" class="inline">
          <input
            name="q"
            type="search"
            aria-label="Search users"
            placeholder="Search by username, name or email"
            value="${o.search}"
          />
          <button type="submit" class="secondary">Search</button>
        </form>
      </section>

      <section class="card scroll">
        <table>
          <thead>
            <tr>
              <th>User</th>
              <th>Email</th>
              <th>Plan</th>
              <th>Created</th>
              <th>Last seen</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${o.users.map(row)}
          </tbody>
        </table>
      </section>

      <section class="card">
        <h2>Create a user</h2>
        <p class="small muted">
          They get an email with a link to choose their password; you never see it. Admins are made only with the server
          command (see the README).
        </p>
        <form method="post" action="/admin/users">
          ${csrfField}
          <div class="two">
            <div>
              <label for="new-username">Username</label>
              <input
                id="new-username"
                name="username"
                type="text"
                required
                autocapitalize="none"
                spellcheck="false"
                value="${v.username ?? ""}"
              />
            </div>
            <div>
              <label for="new-name">Name</label>
              <input id="new-name" name="name" type="text" required maxlength="60" value="${v.name ?? ""}" />
            </div>
            <div>
              <label for="new-email">Email</label>
              <input id="new-email" name="email" type="email" required maxlength="254" value="${v.email ?? ""}" />
            </div>
            <div>
              <label for="new-country">Country</label>
              ${countrySelect("new-country", v.country)}
            </div>
            <div>
              <label for="new-tier">Plan</label>
              <select id="new-tier" name="tier">
                ${tierOptions(v.tier ?? "free")}
              </select>
            </div>
          </div>
          <button type="submit">Create user</button>
        </form>
      </section>

      <section class="card scroll">
        <h2>Recent actions and payments</h2>
        ${
          o.audit.length === 0
            ? html`<p class="muted">None yet.</p>`
            : html`<table>
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Who</th>
                    <th>What</th>
                    <th>User</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  ${o.audit.map(
                    (a) =>
                      html`<tr>
                        <td>${time(a.at)}</td>
                        <td>${a.actor}</td>
                        <td>${a.action}</td>
                        <td>${a.target}</td>
                        <td class="muted">${a.detail}</td>
                      </tr>`,
                  )}
                </tbody>
              </table>`
        }
      </section>`,
  );
}
