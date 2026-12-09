// Pages for signed-out visitors: sign in, register, confirm the email, forgotten password.
import { html, type Html } from "../html.ts";
import { PASSWORD_MIN, type User } from "../users.ts";
import { alert, countrySelect, layout, signOutButton, type PageContext } from "./layout.ts";

const nextField = (next: string | undefined) => (next ? html`<input type="hidden" name="next" value="${next}" />` : "");

function countdownScript(lockedMs: number): string {
  if (lockedMs <= 0) return "";
  // Re-enables the form when the wait is over.
  return `(function(){var end=Date.now()+${Math.ceil(lockedMs)};var f=document.getElementById("signin");var o=document.getElementById("wait");
function tick(){var s=Math.max(0,Math.ceil((end-Date.now())/1000));if(o)o.textContent=Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
if(s<=0){f.disabled=false;if(o)o.parentNode.textContent="You can try again now.";}else setTimeout(tick,500);}tick();})();`;
}

export function loginPage(
  ctx: PageContext,
  o: { error?: string; notice?: string; login?: string; next?: string; lockedMs?: number; registerOpen?: boolean },
): Html {
  const locked = (o.lockedMs ?? 0) > 0;
  return layout(
    ctx,
    "Sign in",
    html`<h1>Sign in</h1>
      <p class="sub">One account for every Axis app.</p>
      ${alert(o.notice, "ok")}
      ${
        locked
          ? html`<p class="alert" role="alert">Too many failed attempts. Try again in <span id="wait"></span>.</p>`
          : alert(o.error)
      }
      <form class="card" method="post" action="/login">
        <fieldset id="signin" ${locked ? html`disabled` : ""}>
          ${nextField(o.next)}
          <label for="login">Username or email</label>
          <input
            id="login"
            name="login"
            type="text"
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
            required
            value="${o.login ?? ""}"
            ${o.login ? "" : html`autofocus`}
          />
          <label for="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autocomplete="current-password"
            required
            ${o.login ? html`autofocus` : ""}
          />
          <label class="check"><input type="checkbox" name="remember" value="1" /> Keep me signed in</label>
          <button type="submit" class="wide">Sign in</button>
        </fieldset>
        <div class="links">
          <a href="/forgot">Forgot your password?</a>
          ${
            o.registerOpen
              ? html`<a href="/register${o.next ? `?next=${encodeURIComponent(o.next)}` : ""}">Create an account</a>`
              : ""
          }
        </div>
      </form>
      <p class="small muted">
        Either way, 12 hours without using Axis signs you out. “Keep me signed in” keeps you in when the browser
        closes, for up to 14 days. Leave it off on a computer others use.
      </p>`,
    { narrow: true, script: countdownScript(o.lockedMs ?? 0) },
  );
}

/** Someone signed in opened the sign-in page: carry on, or sign out to switch accounts. */
export function signedInPage(ctx: PageContext & { user: User; csrf: string }, next: string): Html {
  return layout(
    ctx,
    "Signed in",
    html`<h1>You're signed in</h1>
      <p class="sub">as <strong>${ctx.user.name}</strong> (${ctx.user.username}).</p>
      <div class="card">
        <a class="button wide" href="${next}">Continue</a>
        <p class="small muted">To use another account, sign out first.</p>
        ${signOutButton(ctx.csrf)}
      </div>`,
    { narrow: true },
  );
}

export interface RegisterValues {
  username?: string;
  name?: string;
  email?: string;
  country?: string;
}

export function registerPage(ctx: PageContext, o: { error?: string; values?: RegisterValues; next?: string }): Html {
  const v = o.values ?? {};
  return layout(
    ctx,
    "Create an account",
    html`<h1>Create an account</h1>
      <p class="sub">Free, for good: the text editor, the calendar and email. Ask an admin for more.</p>
      ${alert(o.error)}
      <form class="card" method="post" action="/register">
        ${nextField(o.next)}
        <label for="username">Username</label>
        <input
          id="username"
          name="username"
          type="text"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          required
          minlength="3"
          maxlength="32"
          pattern="[a-z0-9._\\-]+"
          value="${v.username ?? ""}"
        />
        <p class="hint">3–32 characters: a–z, digits, dots, dashes and underscores. Others may see it.</p>
        <label for="name">Your name</label>
        <input id="name" name="name" type="text" autocomplete="name" required maxlength="60" value="${v.name ?? ""}" />
        <label for="email">Email</label>
        <input
          id="email"
          name="email"
          type="email"
          autocomplete="email"
          required
          maxlength="254"
          value="${v.email ?? ""}"
        />
        <p class="hint">We send a link to confirm it. It's also how you reset a forgotten password.</p>
        <label for="country">Country</label>
        ${countrySelect("country", v.country)}
        <p class="hint">Sets the currency of paid plans: reais in Brazil, US dollars everywhere else.</p>
        <label for="password">Password</label>
        <input
          id="password"
          name="password"
          type="password"
          autocomplete="new-password"
          required
          minlength="${PASSWORD_MIN}"
        />
        <p class="hint">At least ${PASSWORD_MIN} characters. A few unrelated words make a good one.</p>
        <div class="trap" aria-hidden="true">
          <label for="website">Leave this empty</label
          ><input id="website" name="website" type="text" tabindex="-1" autocomplete="off" />
        </div>
        <button type="submit" class="wide">Create account</button>
        <div class="links"><span class="muted">Already have one?</span><a href="/">Sign in</a></div>
      </form>`,
    { narrow: true },
  );
}

/** A page with a heading, a message and a way on. */
export function messagePage(
  ctx: PageContext,
  title: string,
  message: Html | string,
  o: { kind?: "ok" | "info" | "error"; link?: { href: string; label: string } } = {},
): Html {
  return layout(
    ctx,
    title,
    html`<h1>${title}</h1>
      <div class="card">
        ${typeof message === "string" ? alert(message, o.kind ?? "info") : message}
        ${o.link ? html`<a class="button wide" href="${o.link.href}">${o.link.label}</a>` : ""}
      </div>`,
    { narrow: true },
  );
}

/** The correct password, but the email isn't confirmed yet. */
export function unconfirmedPage(ctx: PageContext, login: string, notice?: string): Html {
  return layout(
    ctx,
    "Confirm your email",
    html`<h1>Confirm your email first</h1>
      ${alert(notice, "ok")}
      <div class="card">
        <p>We sent a link to your email address when you registered. Open it to finish, then sign in.</p>
        <p class="muted small">No email? Look in the spam folder, or send it again.</p>
        <form method="post" action="/confirm/resend">
          <input type="hidden" name="login" value="${login}" />
          <button type="submit" class="secondary wide">Send the link again</button>
        </form>
      </div>
      <p><a href="/">Back to sign in</a></p>`,
    { narrow: true },
  );
}

/** Opened from an email link: a button, so mail scanners that open links can't use them up. */
export function tokenActionPage(
  ctx: PageContext,
  o: { title: string; text: string; action: string; token: string; button: string },
): Html {
  return layout(
    ctx,
    o.title,
    html`<h1>${o.title}</h1>
      <form class="card" method="post" action="${o.action}">
        <p>${o.text}</p>
        <input type="hidden" name="token" value="${o.token}" />
        <button type="submit" class="wide">${o.button}</button>
      </form>`,
    { narrow: true },
  );
}

export function forgotPage(ctx: PageContext, o: { error?: string; email?: string }): Html {
  return layout(
    ctx,
    "Forgot your password",
    html`<h1>Forgot your password?</h1>
      <p class="sub">We'll email you a link to choose a new one.</p>
      ${alert(o.error)}
      <form class="card" method="post" action="/forgot">
        <label for="email">Your account's email</label>
        <input id="email" name="email" type="email" autocomplete="email" required value="${o.email ?? ""}" autofocus />
        <button type="submit" class="wide">Send the link</button>
        <div class="links"><a href="/">Back to sign in</a></div>
      </form>`,
    { narrow: true },
  );
}

export function resetPage(ctx: PageContext, o: { token: string; username: string; error?: string }): Html {
  return layout(
    ctx,
    "Choose a new password",
    html`<h1>Choose a new password</h1>
      <p class="sub">For <strong>${o.username}</strong>. Every device signed in to this account will be signed out.</p>
      ${alert(o.error)}
      <form class="card" method="post" action="/reset">
        <input type="hidden" name="token" value="${o.token}" />
        <input type="text" name="username" value="${o.username}" autocomplete="username" hidden />
        <label for="password">New password</label>
        <input
          id="password"
          name="password"
          type="password"
          autocomplete="new-password"
          required
          minlength="${PASSWORD_MIN}"
          autofocus
        />
        <label for="confirm">The same password again</label>
        <input id="confirm" name="confirm" type="password" autocomplete="new-password" required />
        <button type="submit" class="wide">Save the password</button>
      </form>`,
    { narrow: true },
  );
}
