// The main screen, Bifrost and the upgrade page.
import type { PlanStatus } from "../billing.ts";
import { html, type Html } from "../html.ts";
import type { ModuleEntry } from "../modules.ts";
import { endsAt, type Session, type Sessions } from "../sessions.ts";
import { TIERS, TIER_LABELS, canOpen, isVisible, tiersAbove, type Tier } from "../tiers.ts";
import type { User } from "../users.ts";
import { paidLine } from "./draupnir.ts";
import { alert, layout, time, tip, type PageContext } from "./layout.ts";

type UsageRows = ReturnType<Sessions["usageSummary"]>;

/** "5 h 10 min", "0 min": whole minutes, rounded down, with spaces that don't break the line. */
export function duration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  return hours === 0 ? `${minutes}\u00a0min` : `${hours.toLocaleString("en-US")}\u00a0h\u00a0${minutes % 60}\u00a0min`;
}

type SignedIn = PageContext & { user: User; csrf: string };

export function homePage(
  ctx: SignedIn,
  session: Session,
  usage: UsageRows,
  plan: PlanStatus,
  paymentsOpen: boolean,
  notice?: string,
): Html {
  const { user } = ctx;
  const paid = paidLine(plan);
  return layout(
    { ...ctx, current: "home" },
    "Home",
    html`<h1>Hello, ${user.name}</h1>
      <p class="sub">Signed in as ${user.username}.</p>
      ${alert(notice, "ok")}
      <div class="card">
        <dl class="facts">
          <dt>Plan</dt>
          <dd>
            <span class="badge">${TIER_LABELS[user.tier]}</span>
            ${user.tier !== "admin" && tiersAbove(user.tier).length > 0 ? html` · <a href="/upgrade">See other plans</a>` : ""}
            ${user.tier !== "admin" && (paymentsOpen || plan.latest) ? html` · <a href="/draupnir">Draupnir</a>` : ""}
            ${paid.value ? html`<br /><span class="small muted">${paid}</span>` : ""}
          </dd>
          <dt>Session</dt>
          <dd>
            ${session.remember ? "Kept signed in" : "Ends when you close the browser"}, until ${time(endsAt(session))}
            unless you use it again
          </dd>
        </dl>
        <div class="actions">
          <a class="button" href="/bifrost">Open Bifrost</a>
          <a class="button secondary" href="/account">Account</a>
          ${user.tier === "admin" ? html`<a class="button secondary" href="/admin">Admin panel</a>` : ""}
        </div>
      </div>
      <div class="card">
        <h2 class="tipped">
          Session statistics
          ${tip("usage-tip", "session statistics", "Session time runs while you are signed in on any device, even with nothing open. Active time runs while an app asks the server for something at least every 5 minutes. Neither is worked time: that is in Urd. Days follow Brasília time.")}
        </h2>
        <table>
          <thead>
            <tr>
              <th>Period</th>
              <th>Session time</th>
              <th>Active time</th>
            </tr>
          </thead>
          <tbody>
            ${usage.map(
              (u) =>
                html`<tr>
                  <td>${u.label}<br /><span class="small muted">${u.since ? "since " : ""}<span class="nowrap">${u.shown}</span></span></td>
                  <td>${duration(u.signedMs)}</td>
                  <td>${duration(u.activeMs)}</td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>`,
  );
}

export function appsPage(
  ctx: SignedIn,
  modules: ReadonlyMap<string, ModuleEntry>,
  visits: Readonly<Record<string, number>>,
  favorites: ReadonlySet<string>,
  christmas: boolean,
): Html {
  const tier = ctx.user.tier;
  const visible = [...modules.values()].filter((m) => isVisible(tier, m.tier));
  const mostOpened = (a: ModuleEntry, b: ModuleEntry) =>
    (visits[b.key] ?? 0) - (visits[a.key] ?? 0) || a.name.localeCompare(b.name);
  const open = visible.filter((m) => canOpen(tier, m.tier)).sort(mostOpened);
  const favs = open.filter((m) => favorites.has(m.key));
  const rest = open.filter((m) => !favorites.has(m.key));
  const locked = visible.filter((m) => !canOpen(tier, m.tier)).sort((a, b) => a.name.localeCompare(b.name));
  /** The plans that have modules in `list`, lowest first, each with its own. */
  const byTier = (list: ModuleEntry[]) =>
    TIERS.map((t) => ({ t, list: list.filter((m) => m.tier === t) })).filter((g) => g.list.length > 0);
  const tile = (m: ModuleEntry) => {
    const on = favorites.has(m.key);
    return html`<div class="tile" id="app-${m.key}">
      <a class="app" href="/bifrost/go/${m.key}" target="_blank" rel="noopener">
        <strong>${m.name}</strong><span class="what">${m.what}</span>
        ${m.about ? html`<p class="about">${m.about}</p>` : ""}
      </a>
      <form method="post" action="/bifrost/favorite">
        <input type="hidden" name="csrf" value="${ctx.csrf}" />
        <input type="hidden" name="module" value="${m.key}" />
        <input type="hidden" name="on" value="${on ? "0" : "1"}" />
        <button
          class="link star"
          aria-pressed="${on ? "true" : "false"}"
          title="${on ? `Remove ${m.name} from favorites` : `Make ${m.name} a favorite`}"
          aria-label="Favorite: ${m.name}"
        >
          ${on ? "★" : "☆"}
        </button>
      </form>
    </div>`;
  };
  const lockedTile = (m: ModuleEntry) =>
    html`<div class="app locked">
      <strong>${m.name}</strong><span class="what">${m.what}</span>
      ${m.about ? html`<p class="about">${m.about}</p>` : ""}
      <p class="about"><a href="/upgrade?module=${m.key}">How to get it</a></p>
    </div>`;
  return layout(
    { ...ctx, current: "bifrost" },
    "Bifrost",
    html`<h1>Bifrost</h1>
      <div class="sub tipped">
        Your plan: <span class="badge">${TIER_LABELS[tier]}</span>
        ${tip("order-tip", "the order", "Modules marked ☆ come first. The others are under their plan, the ones you open most first.")}
      </div>
      ${open.length === 0 ? html`<div class="card muted">No modules are installed for your plan yet.</div>` : ""}
      ${
        favs.length > 0
          ? html`<h2 class="gap" id="favorites">Favorites</h2>
              <div class="grid">${favs.map(tile)}</div>`
          : ""
      }
      ${byTier(rest).map(
        (g) =>
          html`<h2 class="gap" id="plan-${g.t}">${TIER_LABELS[g.t]}</h2>
            <div class="grid">${g.list.map(tile)}</div>`,
      )}
      ${
        locked.length > 0
          ? html`<h2 class="gap">Not in your plan</h2>
              ${byTier(locked).map(
                (g) =>
                  html`<h3 class="gap">${TIER_LABELS[g.t]}</h3>
                    <div class="grid">${g.list.map(lockedTile)}</div>`,
              )}`
          : ""
      }`,
    { look: christmas ? "christmas" : "bifrost" },
  );
}

export function upgradePage(
  ctx: SignedIn,
  modules: ReadonlyMap<string, ModuleEntry>,
  supportEmail: string,
  christmas: boolean,
  paymentsOpen: boolean,
  wanted?: ModuleEntry,
): Html {
  const tier: Tier = ctx.user.tier;
  const above = tiersAbove(tier);
  const opens = (t: Tier) =>
    [...modules.values()].filter((m) => m.tier === t).sort((a, b) => a.name.localeCompare(b.name));
  return layout(
    ctx,
    "Plans",
    html`<h1>Plans</h1>
      <p class="sub">You're on <span class="badge">${TIER_LABELS[tier]}</span>.</p>
      ${wanted ? alert(`${wanted.name} needs ${TIER_LABELS[wanted.tier]} or higher.`, "info") : ""}
      ${
        above.length === 0
          ? html`<div class="card">Your plan already opens every module.</div>`
          : html`${above.map((t) => {
              const list = opens(t);
              return html`<div class="card">
                  <h2>${TIER_LABELS[t]}</h2>
                  <p class="muted">Everything in the plans below it${list.length > 0 ? ", and:" : "."}</p>
                  ${
                    list.length > 0
                      ? html`<ul>
                          ${list.map((m) => html`<li><strong>${m.name}</strong> — ${m.what}</li>`)}
                        </ul>`
                      : ""
                  }
                </div>`;
            })}
              ${
                paymentsOpen
                  ? html`<p><a class="button" href="/draupnir">Pay for a plan in Draupnir</a></p>`
                  : html`<p>
                      Plans are changed by an admin for now. Write to
                      <a href="mailto:${supportEmail}">${supportEmail}</a> from your account's email address and say
                      which plan you'd like.
                    </p>`
              }`
      }
      <p><a href="/bifrost">Back to Bifrost</a></p>`,
    { look: christmas ? "christmas" : "bifrost" },
  );
}
