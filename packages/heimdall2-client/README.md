# @axis2/heimdall2-client

How a module of Axis 2 uses [Heimdall 2](../../heimdall2/README.md) for sign-in. Add it to a module with `"@axis2/heimdall2-client": "workspace:*"` in `dependencies`.

## Server: `@axis2/heimdall2-client/server`

```ts
import express from "express";
import { heimdall2Auth, watchDeletedUsers } from "@axis2/heimdall2-client/server";

const auth = heimdall2Auth(); // reads HEIMDALL2_INTERNAL_URL, HEIMDALL2_PUBLIC_URL and AXIS_MODULE
const app = express();
app.use(express.json());
app.use("/api", auth.sameOriginWrites, auth.requireUser);
app.get("/api/me", auth.me);
app.get("/api/things", (req, res) => res.json(store.listThings(auth.user(req).id)));

// Delete the data of users deleted in Heimdall 2, now and every hour.
watchDeletedUsers({
  lastSeq: () => store.lastDeletedSeq(),
  onDeleted: (ids, seq) => store.deleteOwners(ids, seq), // one transaction: delete, then save seq
});
```

| Export                       | What it does                                                                                                                                                                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requireUser`                | Asks Heimdall 2's `/whoami` about the request's cookie. Answers `401 { error, loginUrl }` if nobody is signed in, `503` if Heimdall 2 can't be reached. If the user's plan doesn't include this module, also `401`, with `noAccess: true`.   |
| `user(req)`                  | The signed-in `{ id, username, name, tier, tierLabel }`, in any handler after `requireUser`. **Store `id`**: the username and name can change. `tier` and `tierLabel` ("Tier 2") are for showing only, and missing with an older Heimdall 2. |
| `sameOriginWrites`           | Refuses writes from another origin (`403`) and write bodies that aren't JSON (`415`). The cookie reaches every subdomain, so every module needs this.                                                                                        |
| `me`                         | Handler for `GET /api/me`: `{ id, username, name, tier, tierLabel, accountUrl }`.                                                                                                                                                            |
| `watchDeletedUsers(options)` | Asks Heimdall 2 for users deleted since `lastSeq()`, at start and every hour, and calls `onDeleted(ids, seq)`. The only reason a module ever deletes a user's data.                                                                          |

The middleware takes Node's own request and response, so it works with Express, Connect or plain `node:http`.

`heimdall2Auth()` needs the module's name, as written in `deploy/modules.conf`: `options.module`, else `$AXIS_MODULE` (written by the installer), else the package name pnpm sets when it runs a script (`pnpm dev`). Heimdall 2 answers `403` for a module that isn't installed, so in development add an entry for it to `heimdall2/dev-modules/`.

## Browser: `@axis2/heimdall2-client/browser`

| Export                       | What it does                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `apiFetch(path, init)`       | `fetch` for the module's JSON API. Throws `SignedOutError` on `401`.                                                                        |
| `fetchMe()`                  | `GET /api/me`.                                                                                                                              |
| `goToSignIn(error)`          | Leaves the page for Heimdall 2's sign-in page, which sends the user back here afterwards.                                                   |
| `signInUrl(loginUrl)`        | That page's URL, for a link (e.g. "Sign in again", opened in a new tab so a draft is kept).                                                 |
| `watchForSignIn(id, onBack)` | After the session ended: when the user returns to the tab, calls `onBack` if they signed in again, or reloads the page if someone else did. |

```ts
fetchMe()
  .then(showApp)
  .catch((e) => (e instanceof SignedOutError ? goToSignIn(e) : showError(e)));
```

## Development

The package's `exports` point to `src/*.ts` under the `development` condition (Vite's dev server, and `node --conditions=development` in a module's `dev` script), and to the compiled `dist/` otherwise. `pnpm build` at the root compiles it before the modules that use it.
