# Working on Axis 2

How Axis 2 is built, installed and operated is in [README.md](README.md). This file holds the rules for working on it.

Axis 2 is a new suite, separate from Axis 1 (`../axis-suite`). Never change Axis 1 from here. Both share the server's one Node.js and pnpm: keep `packageManager` in `package.json` and `AXIS_NODE_MAJOR` in `deploy/node.sh` the same as Axis 1's, or each installer would swap the other's pnpm. Both may run on the same machine: Axis 2 prefixes everything it installs with `axis2-` (services, `/opt/axis2`, `/etc/axis2`, `/var/lib/axis2-*`, Caddy sites) and uses its own ports (see `deploy/modules.conf`).

## One module at a time

Work happens on one module at a time, on its own branch, merged into `main` when it is ready.

- Edit only that module's folder. Registering a new module in `deploy/modules.conf` and `pnpm-workspace.yaml` is part of adding it.
- Everything else needs the owner's explicit OK first: other modules (Heimdall, …), `packages/`, `deploy/`, and the shared root config (`package.json`, `tsconfig*.json`, `.oxlintrc.json`, `.prettierrc.json`, `.github/`).
- If a module needs a change to a shared part, stop and propose it. It goes in its own commit and is checked against every module.

## Heimdall is the foundation

Every module depends on Heimdall (`heimdall/`) for sign-in, so its contract with the modules (`/whoami`, `/internal/deleted`, `packages/heimdall-client`) changes only in ways that old modules keep working with. Add, never remove or rename, without the owner's OK.

- Modules store the user's **id**, never the username or email: those can change.
- A module never deletes a user's data unless `/internal/deleted` lists that id.
- Users and their data live in databases on the server, never in this repository. The repository is public.

## Dates and language

Every module shows dates and times the same way, whatever language the reader's browser uses and however the dates are stored. The interface is English only, with no internationalization.

- Dates are ISO 8601, `2026-12-15`; months are `2026-12`. Never a day or month without its year (`12-15`, `Dec`, `02`), except as column labels in a grid whose heading gives the year.
- Times are `14:30` on a 24-hour clock, with `:05` seconds where they matter. Date and time together: `2026-12-15 14:30`.
- Weeks start on Monday and are numbered the ISO way (`2026-W51`). There is no setting to change that.
- Where the day of the week is shown, it is the ISO week and day number (Monday is 1) followed by the English name: `2026-12-15 W51-2 Tue`. When the week belongs to the other year, it carries that year: `2027-01-01 2026-W53-5 Fri`. Where the date is already clear from its context, `W51-2 Tue` alone is enough.
- Never format for display with `toLocaleString`, `toLocaleDateString` or `Intl.DateTimeFormat` in the browser's locale: they follow its language. Numbers that need grouping use `"en-US"`.
- No `<input type="date">`, `"time"` or `"datetime-local"`: they show dates the browser's way. Use a text field that takes `YYYY-MM-DD` (and `HH:MM`), with a small Monday-first month to pick from, as Chronos's `DateField` and `TimeField` do. Copy it into the module rather than sharing it.

## Environments

| Where                      | What it is                            | Rules                                                                                                                                                                                                      |
| -------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| This checkout (Windows)    | Development: `pnpm dev`               | Free to use.                                                                                                                                                                                               |
| WSL "Debian" distro        | Test install, the step before the VPS | Install, reconfigure and restart freely. Its data is disposable and needs no backup, unless the owner says it holds something worth keeping.                                                               |
| VPS (`*.gansoazul.com.br`) | Production, shared with a mail server | Never change it without asking first. Prefer step-by-step instructions the owner runs and pastes back, one step at a time, explaining what each does; take over only when asked. Be careful with its data. |

On WSL: `wsl -d Debian -u root -- bash /mnt/c/Users/diogo/Claude/axis-suite2/deploy/install.sh <module> localhost` (from Git Bash, prefix `MSYS_NO_PATHCONV=1`). Finishing a change means installing it there and checking it at its `https://localhost:<local_port>`.

The editor of choice is `vim`. When a step means editing a file by hand, use it, not `nano`.

## Git

The owner is new to Git, so Claude runs it: branches, commits, merges, and cleaning up merged branches. Explain the result in plain words. The repository is public: confirm before every push.

Once the owner asks for a change, go straight through without stopping to ask: branch, change, changelog line, checks, commit, merge into `main`, delete the branch, install in WSL. Then report, and ask only before pushing.

## Versions and changelogs

Each module, and Axis 2 as a whole, has its own version and `CHANGELOG.md`.

- Every change adds a line to its module's changelog under **Unreleased** before it is merged into `main`. Write it for the owner, not for a programmer: what they will notice, and **By hand:** before any step they must take besides the installer.
- A version is made only when the owner deploys, in one release commit:
  - A module at 0.0.N: N = `git rev-list --count --no-merges main -- <module>` plus one (the release commit), counted just before it.
    A renamed module counts its old folder too: `-- heimdall heimdall2`, `-- valhalla valhalla2`. Its old tags (`heimdall2-v…`, `valhalla2-v…`) stay as they are.
  - Axis 2: 0.0.N, N = `git rev-list --count --no-merges main` plus one. Add its entry to the root `CHANGELOG.md` with every module's version.
  - **Unreleased** becomes `## <version> — <date>`, both `package.json` files match, and the commit is tagged `<module>-v<version>` and `axis2-v<version>`, then pushed with `git push origin main --follow-tags`.
- Only the owner moves a module to 1.0.0. Never invent a number. From 1.0.0 on, classify each change as **Major**, **Minor** or **Fix** and say why.
- Never move or delete a tag that has been pushed. A mistake gets a new version.

## Before committing

- **Always**, from the root: `pnpm exec prettier --check .` and `pnpm exec oxlint`.
- **A change inside one module:** `pnpm --filter <module> typecheck`, `pnpm --filter <module> test`, `pnpm --filter <module> build`.
- **A change to Heimdall, `packages/`, `deploy/`, the root config or `pnpm-lock.yaml`:** everything: `pnpm check` and `pnpm build`, plus `bash -n deploy/install.sh`.

Every checkout has LF line endings, Windows included (`.gitattributes`), so write files with LF.
