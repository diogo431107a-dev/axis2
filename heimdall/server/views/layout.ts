// The frame every page shares: head, and the header with the menu and the About box.
import { CURRENCIES, CURRENCY_LABELS } from "../billing.ts";
import { COUNTRIES } from "../countries.ts";
import { html, raw, type Html } from "../html.ts";
import { STOA_ASSETS } from "../stoa.ts";
import { VERSIONS } from "../versions.ts";
import { BIFROST_CSS } from "./bifrost-look.ts";
import type { User } from "../users.ts";

export interface PageContext {
  nonce: string;
  /** The signed-in user, for the menu. */
  user?: User | undefined;
  /** The session's CSRF token, for the sign-out button. */
  csrf?: string | undefined;
  /** Which menu entry is current. */
  current?: "home" | "bifrost" | "draupnir" | "account" | "admin" | undefined;
}

const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" aria-hidden="true" class="logo"><rect width="32" height="32" rx="8" fill="#0f766e"/><path d="M9 23 16 8l7 15M11.8 17.5h8.4" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const FAVICON = `data:image/svg+xml,${encodeURIComponent(LOGO)}`;

const CSS = `
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#fff;--text:#1c2430;--muted:#5d6878;--line:#dfe3ea;--field:#fff;
--accent:#0f766e;--accent-text:#fff;--accent-soft:#e6f4f2;--danger:#b42318;--danger-soft:#fdecea;--ok:#146c43;--ok-soft:#e7f5ee;--radius:10px}
@media (prefers-color-scheme:dark){:root{--bg:#11151b;--card:#181e26;--text:#e7ebf0;--muted:#98a3b3;--line:#2a323d;--field:#11151b;
--accent:#2dd4bf;--accent-text:#06201d;--accent-soft:#12302d;--danger:#f97066;--danger-soft:#3a1d1b;--ok:#4ade80;--ok-soft:#15301f}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;flex-direction:column;background:var(--bg);color:var(--text);
font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--accent)}
header{display:flex;align-items:center;gap:20px;padding:12px 24px;background:var(--card);border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:10px;color:var(--text);font-weight:650;font-size:17px;text-decoration:none}
button.brand{padding:2px 6px 2px 2px;margin:-2px -6px -2px -2px;background:none;border:0;border-radius:8px;color:var(--text);font-weight:650}
button.brand:hover{background:none;filter:none;opacity:.75}
.logo{width:28px;height:28px}
nav{display:flex;align-items:center;gap:4px;margin-left:auto;flex-wrap:wrap}
nav a{padding:6px 10px;border-radius:8px;color:var(--muted);text-decoration:none}
nav a:hover{background:var(--bg);color:var(--text)}
nav a[aria-current]{color:var(--text);font-weight:600}
nav form{margin:0}
main{flex:1;width:100%;max-width:960px;margin:0 auto;padding:32px 20px}
main.narrow{max-width:440px}
h1{margin:0 0 6px;font-size:24px;font-weight:650}
h2{margin:0 0 12px;font-size:17px;font-weight:650}
h3{margin:0 0 10px;font-size:15px;font-weight:650;color:var(--muted)}
.sub{margin:0 0 24px;color:var(--muted)}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:24px;margin-bottom:20px}
fieldset{border:0;margin:0;padding:0;min-width:0}
label{display:block;margin:0 0 6px;font-size:14px;font-weight:550}
.hint{margin:-10px 0 16px;font-size:13px;color:var(--muted)}
input[type=text],input[type=email],input[type=password],input[type=search],select{width:100%;padding:10px 12px;margin:0 0 16px;
background:var(--field);border:1px solid var(--line);border-radius:8px;color:var(--text);font:inherit}
input:focus,select:focus{outline:2px solid var(--accent);outline-offset:0;border-color:transparent}
.check{display:flex;align-items:center;gap:8px;margin:0 0 18px;font-weight:400}
.check input{width:16px;height:16px;margin:0;accent-color:var(--accent)}
button,.button{display:inline-block;padding:10px 16px;border:1px solid transparent;border-radius:8px;background:var(--accent);color:var(--accent-text);
font:inherit;font-weight:600;text-decoration:none;cursor:pointer;text-align:center}
button:hover,.button:hover{filter:brightness(1.08)}
button:focus-visible,.button:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
button.wide,.button.wide{width:100%}
button.secondary,.button.secondary{background:transparent;color:var(--text);border-color:var(--line)}
button.secondary:hover,.button.secondary:hover{background:var(--bg);filter:none}
button.danger{background:var(--danger);color:#fff}
button.link{padding:6px 10px;background:none;color:var(--muted);font-weight:400}
button.link:hover{background:var(--bg);color:var(--text);filter:none}
button:disabled{opacity:.5;cursor:not-allowed}
.alert{margin:0 0 20px;padding:10px 14px;border-radius:8px;background:var(--danger-soft);color:var(--danger);border:1px solid color-mix(in srgb,var(--danger) 30%,transparent)}
.alert.ok{background:var(--ok-soft);color:var(--ok);border-color:color-mix(in srgb,var(--ok) 30%,transparent)}
.alert.info{background:var(--accent-soft);color:var(--text);border-color:color-mix(in srgb,var(--accent) 30%,transparent)}
.links{display:flex;justify-content:space-between;gap:12px;margin-top:18px;font-size:14px}
.muted{color:var(--muted)}
.gap{margin-top:32px}
.sub + .gap{margin-top:0}
h3.gap{margin-top:20px}
h2 + h3.gap{margin-top:0}
.small{font-size:13px}
.nowrap{white-space:nowrap}
.trap{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px}
.app{display:block;padding:16px 18px;border:1px solid var(--line);border-radius:var(--radius);background:var(--card);color:var(--text);text-decoration:none}
a.app:hover{border-color:var(--accent)}
.app strong{display:block;font-size:16px}
.app .what{color:var(--muted);font-size:14px}
.app .about{margin:8px 0 0;font-size:13px;color:var(--muted)}
.app.locked{border-style:dashed;opacity:.75}
.tile{position:relative}
.tile>.app{height:100%;padding-right:48px}
.tile form{position:absolute;top:8px;right:8px;margin:0}
button.star{padding:2px 8px;font-size:20px;line-height:1.2}
button.star[aria-pressed=true]{color:#d99a00}
.badge{display:inline-block;padding:2px 8px;border-radius:999px;background:var(--accent-soft);color:var(--text);font-size:12px;font-weight:600}
.facts{display:grid;grid-template-columns:max-content 1fr;gap:6px 20px;margin:0}
.facts dt{color:var(--muted)}
.facts dd{margin:0}
.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:20px}
table{width:100%;border-collapse:collapse;font-size:14px}
th,td{padding:9px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{color:var(--muted);font-weight:550;font-size:13px}
td form{display:inline}
.row-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
form.row-actions{flex-wrap:nowrap}
.row-actions select,.row-actions input{width:auto;margin:0;padding:6px 8px}
.row-actions button{padding:6px 10px;font-size:13px}
.inline{display:flex;gap:10px;align-items:flex-start}
.inline input{margin:0}
.two{display:grid;grid-template-columns:1fr 1fr;gap:0 16px}
@media (max-width:600px){.two{grid-template-columns:1fr}header{padding:12px 16px}}
.scroll{overflow-x:auto}
.tipped{position:relative}
.tip button{width:20px;height:20px;padding:0;border-color:var(--line);border-radius:50%;background:none;color:var(--muted);font-size:12px;line-height:1;vertical-align:middle}
.tip .bubble{display:none;position:absolute;z-index:5;left:0;right:0;top:100%;max-width:420px;margin-top:4px;padding:10px 14px;border:1px solid var(--line);border-radius:8px;
background:var(--bg);color:var(--text);font-size:13px;font-weight:400;box-shadow:0 8px 24px rgba(0,0,0,.18)}
.tip:hover .bubble,.tip:focus-within .bubble{display:block}
.check-row{display:flex;align-items:center;gap:8px;margin:0 0 18px}
.check-row .check{margin:0}
details summary{cursor:pointer;color:var(--muted)}
.about-box{width:min(340px,calc(100vw - 32px));padding:18px 22px 22px;background:var(--card);color:var(--text);
border:1px solid var(--line);border-radius:var(--radius);box-shadow:0 20px 60px rgba(0,0,0,.25)}
.about-box::backdrop{background:rgba(0,0,0,.4)}
.about-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:6px}
.about-head h2{margin:0}
.about-box .close{padding:2px 8px;background:none;color:var(--muted);font-size:20px;font-weight:400;line-height:1}
.about-box .close:hover{background:var(--bg);color:var(--text);filter:none}
.about-box p{margin:0}
.about-box .facts{margin-top:14px;font-variant-numeric:tabular-nums}
.about-box .small{margin-top:12px}
.stoa{align-self:flex-end;margin:0 12px 12px;position:relative;z-index:1;line-height:0;border-radius:8px}
.stoa:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media (min-width:1120px){.stoa{position:fixed;right:0;bottom:0}}
`;

// Shows every <time datetime> in the reader's own time zone, the suite's way whatever their language:
// "2026-12-15 14:30" on a 24-hour clock.
const LOCAL_TIMES = `document.querySelectorAll("time[datetime]").forEach(function(t){var d=new Date(t.getAttribute("datetime"));
function p(n){return String(n).padStart(2,"0")}
if(!isNaN(d))t.textContent=d.getFullYear()+"-"+p(d.getMonth()+1)+"-"+p(d.getDate())+" "+p(d.getHours())+":"+p(d.getMinutes())});`;

// The way to Stoa: a small tombstone in the corner. Inside the page, so the policy of every other page stays as strict.
const TOMBSTONE = `data:image/webp;base64,${STOA_ASSETS.get("tombstone.webp")?.body.toString("base64") ?? ""}`;
const TO_STOA = html`<a class="stoa" href="/stoa" title="Stoa"
  ><img src="${TOMBSTONE}" alt="Stoa" width="52" height="52"
/></a>`;

/** A moment, shown in UTC until the page's script shows it in the reader's time zone. */
export function time(ms: number | null): Html {
  if (ms === null) return html`<span class="muted">never</span>`;
  const iso = new Date(ms).toISOString();
  return html`<time datetime="${iso}">${iso.slice(0, 16).replace("T", " ")} UTC</time>`;
}

/** The required country list (field "country"), Brazil first. Nothing is chosen until the user picks. */
export function countrySelect(id: string, selected: string | null | undefined, ariaLabel?: string): Html {
  return html`<select id="${id}" name="country" required ${ariaLabel ? html`aria-label="${ariaLabel}"` : ""}>
    <option value="" disabled ${selected ? "" : html`selected`}>Choose your country…</option>
    ${COUNTRIES.map(
      ([code, name]) => html`<option value="${code}" ${code === selected ? html`selected` : ""}>${name}</option>`,
    )}
  </select>`;
}

/** The required currency choice (field "currency"). Nothing is chosen until the user picks. */
export function currencySelect(id: string, selected: string | null | undefined, ariaLabel?: string): Html {
  return html`<select id="${id}" name="currency" required ${ariaLabel ? html`aria-label="${ariaLabel}"` : ""}>
    <option value="" disabled ${selected ? "" : html`selected`}>Choose a currency…</option>
    ${CURRENCIES.map(
      (c) => html`<option value="${c}" ${c === selected ? html`selected` : ""}>${CURRENCY_LABELS[c]}</option>`,
    )}
  </select>`;
}

/**
 * A "?" that shows a short explanation on hover, focus or a tap. The bubble is as wide as the
 * nearest element with the class "tipped". `about` names it for screen readers.
 */
export function tip(id: string, about: string, text: string): Html {
  return html`<span class="tip"
    ><button type="button" aria-label="About ${about}" aria-describedby="${id}">?</button
    ><span class="bubble" role="tooltip" id="${id}">${text}</span></span
  >`;
}

export function signOutButton(csrf: string): Html {
  return html`<form method="post" action="/logout">
    <input type="hidden" name="csrf" value="${csrf}" />
    <button type="submit" class="link">Sign out</button>
  </form>`;
}

// The app name opens the About box with the versions, as in every module of Axis. A popover needs
// no script.
const ABOUT = html`<div id="about" class="about-box" popover>
  <div class="about-head">
    <h2>About Heimdall</h2>
    <button type="button" class="close" popovertarget="about" popovertargetaction="hide" aria-label="Close">×</button>
  </div>
  <p class="muted">Sign-in, plans and accounts for every Axis 2 app.</p>
  <dl class="facts">
    <dt>Version</dt>
    <dd>${VERSIONS.module}</dd>
    <dt>Axis 2</dt>
    <dd>${VERSIONS.suite}</dd>
  </dl>
  ${VERSIONS.dev ? html`<p class="muted small">Development: these are the numbers of the last release.</p>` : ""}
</div>`;

export function layout(
  ctx: PageContext,
  title: string,
  body: Html,
  {
    narrow = false,
    script = "",
    look,
  }: {
    narrow?: boolean;
    script?: string;
    /** Bifrost's snowy plains, or their Christmas version. */
    look?: "bifrost" | "christmas" | undefined;
  } = {},
): Html {
  const { user, csrf, current, nonce } = ctx;
  const item = (key: PageContext["current"], href: string, label: string) =>
    html`<a href="${href}" ${current === key ? raw('aria-current="page"') : ""}>${label}</a>`;
  return html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${title} · Heimdall</title>
        <link rel="icon" href="${FAVICON}" />
        <style nonce="${nonce}">
          ${raw(look ? CSS + BIFROST_CSS : CSS)}
        </style>
      </head>
      <body ${look ? raw(look === "christmas" ? 'class="bifrost christmas"' : 'class="bifrost"') : ""}>
        <header>
          <button type="button" class="brand" popovertarget="about" title="About Heimdall">
            ${raw(LOGO)}<span>Heimdall</span>
          </button>
          ${
            user && csrf
              ? html`<nav aria-label="Main">
                  ${item("home", "/", "Home")} ${item("bifrost", "/bifrost", "Bifrost")}
                  ${item("draupnir", "/draupnir", "Draupnir")} ${item("account", "/account", "Account")}
                  ${user.tier === "admin" ? item("admin", "/admin", "Admin panel") : ""} ${signOutButton(csrf)}
                </nav>`
              : ""
          }
        </header>
        ${ABOUT}
        <main class="${narrow ? "narrow" : ""}">${body}</main>
        ${TO_STOA}
        <script nonce="${nonce}">
          ${raw(LOCAL_TIMES + script)};
        </script>
      </body>
    </html>`;
}

export function alert(message: string | undefined, kind: "error" | "ok" | "info" = "error"): Html {
  if (!message) return html``;
  return html`<p class="alert ${kind === "error" ? "" : kind}" role="${kind === "error" ? "alert" : "status"}">
    ${message}
  </p>`;
}
