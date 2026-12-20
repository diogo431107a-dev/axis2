# @axis2/heimdall-client

How a module of Axis 2 uses [Heimdall](../../heimdall/README.md) for sign-in. Add it to a module with `"@axis2/heimdall-client": "workspace:*"` in `dependencies`.

## Server: `@axis2/heimdall-client/server`

```ts
import express from "express";
import { heimdallAuth, watchDeletedUsers } from "@axis2/heimdall-client/server";

const auth = heimdallAuth(); // reads HEIMDALL_INTERNAL_URL, HEIMDALL_PUBLIC_URL and AXIS_MODULE
const app = express();
app.use(express.json());
app.use("/api", auth.sameOriginWrites, auth.requireUser);
app.get("/api/me", auth.me);
app.get("/api/things", (req, res) => res.json(store.listThings(auth.user(req).id)));

// Delete the data of users deleted in Heimdall, now and every hour.
watchDeletedUsers({
  lastSeq: () => store.lastDeletedSeq(),
  onDeleted: (ids, seq) => store.deleteOwners(ids, seq), // one transaction: delete, then save seq
});
```

| Export                       | What it does                                                                                                                                                                                                                                                                                                |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requireUser`                | Asks Heimdall's `/whoami` about the request's cookie. Answers `401 { error, loginUrl }` if nobody is signed in, `503` if Heimdall can't be reached, or doesn't know this module's name (its reason goes to the journal). If the user's plan doesn't include this module, also `401`, with `noAccess: true`. |
| `user(req)`                  | The signed-in `{ id, username, name, tier, tierLabel }`, in any handler after `requireUser`. **Store `id`**: the username and name can change. `tier` and `tierLabel` ("Tier 2") are for showing only, and missing with an older Heimdall.                                                                  |
| `sameOriginWrites`           | Refuses writes from another origin (`403`) and write bodies that aren't JSON (`415`). The cookie reaches every subdomain, so every module needs this.                                                                                                                                                       |
| `me`                         | Handler for `GET /api/me`: `{ id, username, name, tier, tierLabel, accountUrl }`.                                                                                                                                                                                                                           |
| `watchDeletedUsers(options)` | Asks Heimdall for users deleted since `lastSeq()`, at start and every hour, and calls `onDeleted(ids, seq)`. The only reason a module ever deletes a user's data.                                                                                                                                           |
| `userEmail(id)`              | The user's current `{ email, name }`, or `null` when the account is gone. For a module that mails its user on its own (Hermod), right before sending: use it, never store it. Throws when Heimdall can't be reached, so try again later.                                                                    |
| `userByEmail(email, module)` | `{ id, allowed }` for the confirmed account with that address (case ignored), `allowed` saying whether its plan includes `module`; `null` when there is none. For a module that takes mail from its users (Atman). Throws when Heimdall can't be reached, so try again later.                               |
| `findUser(q, module)`        | `{ id, username, name, allowed }` for the confirmed account with exactly that username, or that email address when `q` has an `@`; `null` when there is none. For sharing with the person a user typed: store the `id`. Throws when Heimdall can't be reached.                                              |
| `userNames(ids)`             | A `Map` from id to the current `{ username, name }`, for showing who something is shared with or by; gone accounts are missing. Kept for five minutes. Throws when Heimdall can't be reached.                                                                                                               |

The middleware takes Node's own request and response, so it works with Express, Connect or plain `node:http`.

`heimdallAuth()` needs the module's name, as written in `deploy/modules.conf`: `options.module`, else `$AXIS_MODULE` (written by the installer), else the package name pnpm sets when it runs a script (`pnpm dev`). Heimdall answers `403` for a module that isn't installed, so in development add an entry for it to `heimdall/dev-modules/`.

## Browser: `@axis2/heimdall-client/browser`

| Export                       | What it does                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `apiFetch(path, init)`       | `fetch` for the module's JSON API. Throws `SignedOutError` on `401`.                                                                        |
| `fetchMe()`                  | `GET /api/me`.                                                                                                                              |
| `goToSignIn(error)`          | Leaves the page for Heimdall's sign-in page, which sends the user back here afterwards.                                                     |
| `signInUrl(loginUrl)`        | That page's URL, for a link (e.g. "Sign in again", opened in a new tab so a draft is kept).                                                 |
| `watchForSignIn(id, onBack)` | After the session ended: when the user returns to the tab, calls `onBack` if they signed in again, or reloads the page if someone else did. |

```ts
fetchMe()
  .then(showApp)
  .catch((e) => (e instanceof SignedOutError ? goToSignIn(e) : showError(e)));
```

## Development

The package's `exports` point to `src/*.ts` under the `development` condition (Vite's dev server, and `node --conditions=development` in a module's `dev` script), and to the compiled `dist/` otherwise. `pnpm build` at the root compiles it before the modules that use it.
