# @axis2/accounts-client

How a module of Axis 2 uses [accounts](../../accounts/README.md) for sign-in. Add it to a module with `"@axis2/accounts-client": "workspace:*"` in `dependencies`.

## Server: `@axis2/accounts-client/server`

```ts
import express from "express";
import { accountsAuth, watchDeletedUsers } from "@axis2/accounts-client/server";

const auth = accountsAuth(); // reads ACCOUNTS_INTERNAL_URL, ACCOUNTS_PUBLIC_URL and AXIS_MODULE
const app = express();
app.use(express.json());
app.use("/api", auth.sameOriginWrites, auth.requireUser);
app.get("/api/me", auth.me);
app.get("/api/things", (req, res) => res.json(store.listThings(auth.user(req).id)));

// Delete the data of users deleted in accounts, now and every hour.
watchDeletedUsers({
  lastSeq: () => store.lastDeletedSeq(),
  onDeleted: (ids, seq) => store.deleteOwners(ids, seq), // one transaction: delete, then save seq
});
```

| Export                       | What it does                                                                                                                                                                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requireUser`                | Asks accounts' `/whoami` about the request's cookie. Answers `401 { error, loginUrl }` if nobody is signed in, `503` if accounts can't be reached. If the user's plan doesn't include this module, also `401`, with `noAccess: true`. |
| `user(req)`                  | The signed-in `{ id, username, name }`, in any handler after `requireUser`. **Store `id`**: the username and name can change.                                                                                                         |
| `sameOriginWrites`           | Refuses writes from another origin (`403`) and write bodies that aren't JSON (`415`). The cookie reaches every subdomain, so every module needs this.                                                                                 |
| `me`                         | Handler for `GET /api/me`: `{ id, username, name, accountUrl }`.                                                                                                                                                                      |
| `watchDeletedUsers(options)` | Asks accounts for users deleted since `lastSeq()`, at start and every hour, and calls `onDeleted(ids, seq)`. The only reason a module ever deletes a user's data.                                                                     |

The middleware takes Node's own request and response, so it works with Express, Connect or plain `node:http`.

`accountsAuth()` needs the module's name, as written in `deploy/modules.conf`: `options.module`, else `$AXIS_MODULE` (written by the installer), else the package name pnpm sets when it runs a script (`pnpm dev`). Accounts answers `403` for a module that isn't installed, so in development add an entry for it to `accounts/dev-modules/`.

## Browser: `@axis2/accounts-client/browser`

| Export                       | What it does                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `apiFetch(path, init)`       | `fetch` for the module's JSON API. Throws `SignedOutError` on `401`.                                                                        |
| `fetchMe()`                  | `GET /api/me`.                                                                                                                              |
| `goToSignIn(error)`          | Leaves the page for accounts' sign-in page, which sends the user back here afterwards.                                                      |
| `signInUrl(loginUrl)`        | That page's URL, for a link (e.g. "Sign in again", opened in a new tab so a draft is kept).                                                 |
| `watchForSignIn(id, onBack)` | After the session ended: when the user returns to the tab, calls `onBack` if they signed in again, or reloads the page if someone else did. |

```ts
fetchMe()
  .then(showApp)
  .catch((e) => (e instanceof SignedOutError ? goToSignIn(e) : showError(e)));
```

## Development

The package's `exports` point to `src/*.ts` under the `development` condition (Vite's dev server, and `node --conditions=development` in a module's `dev` script), and to the compiled `dist/` otherwise. `pnpm build` at the root compiles it before the modules that use it.
