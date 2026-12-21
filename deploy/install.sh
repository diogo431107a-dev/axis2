#!/usr/bin/env bash
# Installs or updates one module of Axis 2 on Debian 13 (trixie). Safe to re-run.
#
#   sudo bash deploy/install.sh <module> [domain]
#
# The first run on a server needs the domain; later runs reuse it from /etc/axis2/suite.env.
# The domain decides where every module is served:
#   example.com     https://<host>.example.com (host from deploy/modules.conf), Let's Encrypt (needs DNS);
#                   a host like www/blog means the folder /blog of https://www.example.com
#   localhost       https://localhost:<local_port>, signed by Caddy's local CA (WSL)
#   203.0.113.10    https://203.0.113.10:<local_port>, self-signed
#
# A module is built from this checkout into /opt/axis2/<module>, runs as the systemd service
# axis2-<module> under its own system user, keeps its data in /var/lib/axis2-<module>, and is
# served by Caddy through /etc/caddy/sites.d/axis2-<module>.caddy. A module in a folder of a site
# (host www/blog) has only its routes, in /etc/caddy/sites.d/www.d/axis2-<module>.caddy: the site
# www.<domain> isn't Axis 2's, and must import that folder.
#
# A module with deploy/axis2-<module>.socket starts on demand: systemd listens on its port and
# starts the service at the first request, and the service stops itself once it has been idle.
# Its deploy/axis2-<module>.timer, if it has one, wakes it now and then for work it must do even
# when nobody visits.
#
# Everything is named axis2-… or lives under /etc/axis2, /opt/axis2 and /var/cache/axis2, so
# nothing else on the server is touched. Caddy's main Caddyfile is not ours: it only has to
# import /etc/caddy/sites.d/*.caddy.
set -euo pipefail

die() {
  echo "$*" >&2
  exit 1
}

SUITE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONF_DIR=/etc/axis2
CACHE_DIR=/var/cache/axis2
MODULE="${1:-}"
DOMAIN="${2:-}"

[[ $EUID -eq 0 ]] || die "Please run as root (sudo)."
[[ -n $MODULE ]] || die "Usage: sudo bash $0 <module> [domain]"
# On WSL, Windows' own node and pnpm are on the PATH; always use the Linux ones.
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

MODULE_DIR="$SUITE_DIR/$MODULE"
SERVICE="axis2-$MODULE"
APP_DIR="/opt/axis2/$MODULE"

# ---- The module and its ports ----------------------------------------------------------------

# deploy/modules.conf without comments and blank lines: module port local_port host tier
registry() { sed -e 's/\r$//' -e 's/#.*//' "$SUITE_DIR/deploy/modules.conf" | awk 'NF'; }

dupes=$(registry | awk '{ print $2; print $3 }' | sort | uniq -d | xargs)
[[ -z $dupes ]] || die "deploy/modules.conf uses these ports twice: $dupes"
read -r PORT LOCAL_PORT HOST_NAME TIER < <(registry | awk -v m="$MODULE" '$1 == m { print $2, $3, $4, $5 }') || true
[[ -n ${PORT:-} && -n ${TIER:-} ]] || die "Unknown module '$MODULE'. The modules are listed in deploy/modules.conf."
[[ $TIER =~ ^(-|free|1|2|3|admin)$ ]] || die "deploy/modules.conf: '$TIER' isn't a tier (free, 1, 2, 3, admin, or - for heimdall)."
# A host like www/blog: the folder /blog of the site www.<domain>, which isn't the installer's.
SITE_HOST=$HOST_NAME
MOUNT_PATH=""
if [[ ${HOST_NAME:-} == */* ]]; then
  SITE_HOST=${HOST_NAME%%/*}
  MOUNT_PATH=/${HOST_NAME#*/}
  [[ $SITE_HOST =~ ^[a-z0-9-]+$ && $MOUNT_PATH =~ ^/[a-z0-9-]+$ ]] ||
    die "deploy/modules.conf: '$HOST_NAME' isn't a host (blog) or a host and a folder (www/blog)."
fi
read -r HEIMDALL_PORT HEIMDALL_LOCAL_PORT HEIMDALL_HOST < <(registry | awk '$1 == "heimdall" { print $2, $3, $4 }') || true
for f in "$SERVICE.service" "$SERVICE.caddy"; do
  [[ -f $MODULE_DIR/deploy/$f ]] || die "Missing $MODULE/deploy/$f."
done
ON_DEMAND=""
[[ -f $MODULE_DIR/deploy/$SERVICE.socket ]] && ON_DEMAND=1
# The module's version, from its package.json (what CHANGELOG.md and the git tag call it).
VERSION=$(sed -n 's/^  "version": "\([^"]*\)".*/\1/p' "$MODULE_DIR/package.json")

# ---- The domain ------------------------------------------------------------------------------

if [[ -z $DOMAIN && -f $CONF_DIR/suite.env ]]; then
  DOMAIN=$(sed -n 's/^AXIS_DOMAIN=//p' "$CONF_DIR/suite.env")
fi
[[ -n $DOMAIN ]] || die "First install on this server: also give the domain, e.g. sudo bash $0 $MODULE example.com"
[[ $DOMAIN =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || die "Not a domain, 'localhost' or an IPv4 address: $DOMAIN"
if [[ -f $CONF_DIR/suite.env ]] && ! grep -qx "AXIS_DOMAIN=$DOMAIN" "$CONF_DIR/suite.env"; then
  echo "Note: the domain changes to $DOMAIN. Re-run this installer for every other module too."
fi

# On localhost or a bare IP, every module shares one host and has its own port.
LOCAL_MODE=""
IS_IP=""
[[ $DOMAIN =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] && IS_IP=1
[[ $DOMAIN == localhost || -n $IS_IP ]] && LOCAL_MODE=1

# public_url <host> <local_port>
public_url() {
  if [[ -z $LOCAL_MODE ]]; then
    echo "https://$1.$DOMAIN"
  elif [[ $2 == 443 ]]; then
    echo "https://$DOMAIN"
  else
    echo "https://$DOMAIN:$2"
  fi
}

# Where the module is: the site's address, plus its folder for a module in one (no trailing slash).
URL=$(public_url "$SITE_HOST" "$LOCAL_PORT")$MOUNT_PATH
if [[ -n $LOCAL_MODE ]]; then
  SITE=$(public_url "$SITE_HOST" "$LOCAL_PORT")
  PUBLIC_PORT=$LOCAL_PORT
else
  SITE="$SITE_HOST.$DOMAIN" # a bare host name also gets Caddy's HTTP-to-HTTPS redirect
  PUBLIC_PORT=443
fi

# ---- Packages and toolchain ------------------------------------------------------------------

echo "==> Packages (caddy, rsync, curl)"
apt-get update -q
apt-get install -y -q caddy rsync curl ca-certificates

CADDYFILE=/etc/caddy/Caddyfile
grep -qE '^\s*import\s+/etc/caddy/sites\.d/\*\.caddy' "$CADDYFILE" 2>/dev/null ||
  die "$CADDYFILE must contain the line: import /etc/caddy/sites.d/*.caddy
Add that line to $CADDYFILE (sudo vim $CADDYFILE) and run this again."

# shellcheck source=node.sh
source "$SUITE_DIR/deploy/node.sh"
echo "==> Node.js $AXIS_NODE_MAJOR+ and pnpm"
ensure_node
ensure_pnpm "$SUITE_DIR/package.json"

# ---- Build -----------------------------------------------------------------------------------

echo "==> Building $MODULE"
# A clean copy every time, so nothing stale from an earlier build gets deployed.
# Files on /mnt/c look world-writable to Linux; --chmod gives the copy normal permissions.
BUILD_DIR="$CACHE_DIR/build"
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR"
rsync -a --chmod=Du=rwx,Dgo=rx,Fu=rw,Fgo=r \
  --exclude node_modules/ --exclude dist/ --exclude '/*/data/' --exclude .git/ --exclude '*.db*' \
  --exclude '*.tsbuildinfo' --exclude dev.secrets \
  "$SUITE_DIR/" "$BUILD_DIR/"
cd "$BUILD_DIR"
# Keep pnpm's package store next to the build, where every pnpm command below finds it.
printf '\nstoreDir: %s\n' "$CACHE_DIR/pnpm-store" >>pnpm-workspace.yaml
pnpm() { CI=true /usr/bin/pnpm "$@"; }
pnpm install --frozen-lockfile --filter "$MODULE..."
pnpm --filter "$MODULE..." run build
# Only the module's built files and its runtime dependencies (including workspace packages).
rm -rf "$APP_DIR.new"
mkdir -p "$(dirname "$APP_DIR")"
pnpm --filter "$MODULE" deploy --prod "$APP_DIR.new" >/dev/null
chmod -R u=rwX,go=rX "$APP_DIR.new"
cd /
rm -rf "$BUILD_DIR"

# ---- Its system user -------------------------------------------------------------------------

if ! id -u "$SERVICE" >/dev/null 2>&1; then
  echo "==> Making the system user $SERVICE"
  useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$SERVICE"
fi

# ---- Configuration ---------------------------------------------------------------------------

echo "==> Configuration in $CONF_DIR"
mkdir -p "$CONF_DIR" "$CONF_DIR/modules.d"
cookie_domain=""
[[ -z $LOCAL_MODE ]] && cookie_domain=$DOMAIN
suite_env="# Written by axis2 deploy/install.sh from the domain it was given. Read by every module.
AXIS_DOMAIN=$DOMAIN
HEIMDALL_INTERNAL_URL=http://127.0.0.1:$HEIMDALL_PORT
HEIMDALL_PUBLIC_URL=$(public_url "$HEIMDALL_HOST" "$HEIMDALL_LOCAL_PORT")
# Heimdall shares its cookie with every subdomain of this. Empty on localhost or an IP address,
# where all modules share one host and the cookie needs no domain.
COOKIE_DOMAIN=$cookie_domain"
suite_changed=""
if [[ ! -f $CONF_DIR/suite.env || $(<"$CONF_DIR/suite.env") != "$suite_env" ]]; then
  printf '%s\n' "$suite_env" >"$CONF_DIR/suite.env"
  suite_changed=1
fi
module_env=("# Written by axis2 deploy/install.sh from deploy/modules.conf."
  "AXIS_MODULE=$MODULE" "HOST=127.0.0.1" "PORT=$PORT" "PUBLIC_URL=$URL")
# Modules that send mail (Heimdall, Hermod, Chronos) write it to the journal on localhost or an IP
# address (WSL): there is no mail server.
MAIL_MODULES=" heimdall hermod chronos "
[[ $MAIL_MODULES == *" $MODULE "* && -n $LOCAL_MODE ]] && module_env+=("MAIL_MODE=log")
printf '%s\n' "${module_env[@]}" >"$CONF_DIR/$MODULE.env"
chmod 644 "$CONF_DIR/suite.env" "$CONF_DIR/$MODULE.env"

# The mailbox password of a module that sends mail: put there by hand, never replaced. systemd
# needs the file, so an empty one stands in until then. Meanwhile Heimdall writes its mail to the
# journal, Hermod keeps its letters until it can send them, and Chronos sends no daily emails.
SMTP_FILE=$CONF_DIR/$MODULE-smtp.password
if [[ $MAIL_MODULES == *" $MODULE "* ]]; then
  [[ -e $SMTP_FILE ]] || (umask 077 && : >"$SMTP_FILE")
  # It holds a password: root only, whoever made it.
  chown root:root "$SMTP_FILE"
  chmod 600 "$SMTP_FILE"
  if [[ -z $LOCAL_MODE && ! -s $SMTP_FILE ]]; then
    if [[ $MODULE == heimdall ]]; then
      echo "    Note: $SMTP_FILE is empty, so Heimdall writes its mail to the journal instead of"
      echo "    sending it. See \"Registration and email\" in Heimdall's README."
    elif [[ $MODULE == hermod ]]; then
      echo "    Note: $SMTP_FILE is empty, so Hermod sends no letters until it holds the"
      echo "    password of hermod@. See \"Turning on sending\" in Hermod's README."
    else
      echo "    Note: $SMTP_FILE is empty, so Chronos sends no daily emails until it holds the"
      echo "    password of chronos@. See \"Daily email\" in Chronos's README."
    fi
  fi
fi

# Atman's mailbox password, for reading gtd@ (capture by email): put there by hand, never
# replaced. An empty one stands in until then, and mail to gtd@ waits in the mailbox meanwhile.
IMAP_FILE=$CONF_DIR/atman-imap.password
if [[ $MODULE == atman ]]; then
  [[ -e $IMAP_FILE ]] || (umask 077 && : >"$IMAP_FILE")
  chown root:root "$IMAP_FILE"
  chmod 600 "$IMAP_FILE"
  if [[ -z $LOCAL_MODE && ! -s $IMAP_FILE ]]; then
    echo "    Note: $IMAP_FILE is empty, so Atman doesn't read mail sent to gtd@ yet."
    echo "    See \"Capture by email\" in Atman's README."
  fi
fi

# Heimdall's PayPal settings for Draupnir (mode, client_id, client_secret): put there by hand,
# never replaced. An empty one stands in until then, and payments stay off meanwhile.
PAYPAL_FILE=$CONF_DIR/heimdall-paypal.secret
if [[ $MODULE == heimdall ]]; then
  [[ -e $PAYPAL_FILE ]] || (umask 077 && : >"$PAYPAL_FILE")
  chown root:root "$PAYPAL_FILE"
  chmod 600 "$PAYPAL_FILE"
  if [[ ! -s $PAYPAL_FILE ]]; then
    echo "    Note: $PAYPAL_FILE is empty, so payments in Draupnir are off."
    echo "    See \"Payments (Draupnir)\" in Heimdall's README."
  fi
fi

# A module whose unit loads $CONF_DIR/<module>.key (LoadCredential=) gets that key on its first
# install: 32 random bytes, readable by root only; systemd hands it to the service. An existing
# key is never replaced, since what was encrypted with it can't be read with another one.
KEY_FILE="$CONF_DIR/$MODULE.key"
if grep -q "^LoadCredential=.*:$KEY_FILE$" "$MODULE_DIR/deploy/$SERVICE.service" && [[ ! -e $KEY_FILE ]]; then
  echo "==> Making $MODULE's key: $KEY_FILE"
  echo "    Back it up now, somewhere safe and apart from the server: without it, $MODULE's data can't be read."
  (umask 077 && head -c 32 /dev/urandom | base64 >"$KEY_FILE.new")
  mv "$KEY_FILE.new" "$KEY_FILE"
fi

# Every other file the unit loads from $CONF_DIR (LoadCredential=…:/etc/axis2/<file>) is an API key
# or password put there by hand, never replaced. systemd refuses to start the service while one is
# missing, so an empty one, root only, stands in until then: the module goes without what that key
# opens (Valhalla, which can't go without its Claude key, says so in its journal and doesn't start).
while IFS= read -r cred; do
  [[ $cred == "$KEY_FILE" || -e $cred ]] && continue
  (umask 077 && : >"$cred")
  echo "    Note: $cred was missing, so it is now empty: what its key opens stays off until it is"
  echo "    put there by hand. See $MODULE's README."
done < <(sed -n -e 's/\r$//' -e "s|^LoadCredential=[^:]*:\($CONF_DIR/[^/]*\)$|\1|p" \
  "$MODULE_DIR/deploy/$SERVICE.service")

# A module of Bifrost: its entry for Heimdall, from modules.conf and its package.json's
# "axis2" field ({ "name", "what", "about" }). Heimdall reads them when it starts.
modules_changed=""
if [[ $TIER != "-" ]]; then
  entry=$(/usr/bin/node -e '
    const [pkgFile, key, url, tier] = process.argv.slice(1);
    const info = require(pkgFile).axis2 ?? {};
    console.log(JSON.stringify({ key, name: info.name ?? key, what: info.what ?? "", about: info.about ?? "", url, tier }, null, 2));
  ' "$MODULE_DIR/package.json" "$MODULE" "$URL" "$TIER")
  if [[ ! -f $CONF_DIR/modules.d/$MODULE.json || $(<"$CONF_DIR/modules.d/$MODULE.json") != "$entry" ]]; then
    printf '%s\n' "$entry" >"$CONF_DIR/modules.d/$MODULE.json"
    chmod 644 "$CONF_DIR/modules.d/$MODULE.json"
    modules_changed=1
  fi
fi

# Other apps on this server that Bifrost lists like modules (deploy/links/*.json: key, name, what,
# about, host, tier), at https://<host>.<domain>. Written with Heimdall, which restarts below, and
# marked "link" so that one taken out of deploy/links is taken out of Bifrost too. None on
# localhost or a bare IP address, where those apps don't exist.
if [[ $MODULE == heimdall ]]; then
  /usr/bin/node -e '
    const fs = require("node:fs");
    const [linksDir, outDir, domain, local, modulesConf] = process.argv.slice(1);
    const modules = new Set(fs.readFileSync(modulesConf, "utf8").split("\n").map((l) => l.replace(/#.*/, "").trim().split(/\s+/)[0]).filter(Boolean));
    const wanted = new Map();
    if (!local && fs.existsSync(linksDir)) {
      for (const file of fs.readdirSync(linksDir).filter((f) => f.endsWith(".json")).sort()) {
        const l = JSON.parse(fs.readFileSync(`${linksDir}/${file}`, "utf8"));
        if (!/^[a-z0-9-]+$/.test(l.key ?? "") || !/^[a-z0-9-]+$/.test(l.host ?? "")) throw new Error(`${file}: needs a key and a host`);
        if (modules.has(l.key)) throw new Error(`${file}: ${l.key} is already a module in deploy/modules.conf`);
        const entry = { key: l.key, name: l.name ?? l.key, what: l.what ?? "", about: l.about ?? "", url: `https://${l.host}.${domain}`, tier: l.tier, link: true };
        wanted.set(`${l.key}.json`, JSON.stringify(entry, null, 2) + "\n");
      }
    }
    for (const file of fs.readdirSync(outDir).filter((f) => f.endsWith(".json"))) {
      const old = JSON.parse(fs.readFileSync(`${outDir}/${file}`, "utf8"));
      if (old.link === true && !wanted.has(file)) {
        fs.rmSync(`${outDir}/${file}`);
        console.log(`==> Bifrost no longer lists ${old.name}`);
      }
    }
    for (const [file, text] of wanted) {
      const path = `${outDir}/${file}`;
      if (fs.existsSync(path) && fs.readFileSync(path, "utf8") === text) continue;
      fs.writeFileSync(path, text, { mode: 0o644 });
      console.log(`==> Bifrost lists ${JSON.parse(text).name} (${JSON.parse(text).url})`);
    }
  ' "$SUITE_DIR/deploy/links" "$CONF_DIR/modules.d" "$DOMAIN" "$LOCAL_MODE" "$SUITE_DIR/deploy/modules.conf"
fi

# ---- Service ---------------------------------------------------------------------------------

echo "==> Installing $MODULE ${VERSION:-(no version)} to $APP_DIR and (re)starting $SERVICE"
install -m 644 "$MODULE_DIR/deploy/$SERVICE.service" "/etc/systemd/system/$SERVICE.service"
if [[ -n $ON_DEMAND ]]; then
  # Its port comes from deploy/modules.conf, as the Caddy site's does.
  sed -e "s|@PORT@|$PORT|" "$MODULE_DIR/deploy/$SERVICE.socket" >"/etc/systemd/system/$SERVICE.socket"
  chmod 644 "/etc/systemd/system/$SERVICE.socket"
  if [[ -f $MODULE_DIR/deploy/$SERVICE.timer ]]; then
    install -m 644 "$MODULE_DIR/deploy/$SERVICE.timer" "/etc/systemd/system/$SERVICE.timer"
  fi
fi
rm -rf "$APP_DIR.old"
if [[ -d $APP_DIR ]]; then mv "$APP_DIR" "$APP_DIR.old"; fi
mv "$APP_DIR.new" "$APP_DIR"
systemctl daemon-reload
if [[ -n $ON_DEMAND ]]; then
  # What starts with the server is the socket, not the service. The service stops now, and the
  # new version starts at the next visit (the health check below is one).
  systemctl stop "$SERVICE"
  systemctl enable "$SERVICE.socket" >/dev/null
  systemctl restart "$SERVICE.socket"
  if [[ -f /etc/systemd/system/$SERVICE.timer ]]; then
    systemctl enable "$SERVICE.timer" >/dev/null
    systemctl restart "$SERVICE.timer"
  fi
else
  systemctl enable "$SERVICE" >/dev/null
  systemctl restart "$SERVICE"
fi
rm -rf "$APP_DIR.old"

# Heimdall's server command, run as the service's own user against the same database.
if [[ $MODULE == heimdall ]]; then
  cat >/usr/local/sbin/heimdall <<'EOF'
#!/bin/sh
# Written by axis2 deploy/install.sh: Heimdall's server command. Makes admins, and is the way back
# in when every admin is locked out. Usage: sudo heimdall help
[ "$(id -u)" -eq 0 ] || { echo "Please run it with sudo." >&2; exit 1; }
cd /opt/axis2/heimdall || exit 1
exec runuser -u axis2-heimdall -- env STATE_DIRECTORY=/var/lib/axis2-heimdall \
  /usr/bin/node /opt/axis2/heimdall/dist/server/cli.js "$@"
EOF
  chmod 755 /usr/local/sbin/heimdall
fi

# A change in suite.env or in the list of modules reaches the running modules by a restart.
# Only modules installed on this machine: try-restart refuses a unit that doesn't exist.
others=$(registry | awk -v m="$MODULE" '$1 != m { print "axis2-" $1 }' |
  while read -r unit; do if [[ -f /etc/systemd/system/$unit.service ]]; then echo "$unit"; fi; done | xargs)
if [[ -n $suite_changed && -n $others ]]; then
  # shellcheck disable=SC2086
  systemctl try-restart $others
elif [[ -n $modules_changed && $MODULE != heimdall ]]; then
  echo "==> Telling Heimdall about $MODULE"
  systemctl try-restart axis2-heimdall
fi

# ---- Caddy -----------------------------------------------------------------------------------

echo "==> Caddy site $URL"
tls="# automatic HTTPS"
[[ -n $IS_IP ]] && tls="tls internal"
mkdir -p /etc/caddy/sites.d
caddy_site() {
  sed -e "s|@SITE@|$SITE|" -e "s|@PORT@|$PORT|" -e "s|@APP_DIR@|$APP_DIR|" -e "s|@TLS@|$tls|" \
    -e "s|@MOUNT@|$MOUNT_PATH|g" "$MODULE_DIR/deploy/$SERVICE.caddy"
}
SNIPPET=""
if [[ -z $MOUNT_PATH ]]; then
  caddy_site >"/etc/caddy/sites.d/$SERVICE.caddy"
else
  # Only the module's routes, for the site that imports its folder. On localhost or an IP there
  # is no such site, so the module gets a site of its own around the same routes.
  mkdir -p "/etc/caddy/sites.d/$SITE_HOST.d"
  SNIPPET="/etc/caddy/sites.d/$SITE_HOST.d/$SERVICE.caddy"
  caddy_site >"$SNIPPET"
  if [[ -n $LOCAL_MODE ]]; then
    printf '# %s in its folder, on a site of its own. Written by axis2 deploy/install.sh.\n%s {\n\t%s\n\timport %s\n}\n' \
      "$MODULE" "$SITE" "$tls" "$SNIPPET" >"/etc/caddy/sites.d/$SERVICE.caddy"
  else
    rm -f "/etc/caddy/sites.d/$SERVICE.caddy"
  fi
fi
caddy_out=$(caddy validate --config "$CADDYFILE" --adapter caddyfile 2>&1) || die "Caddy refused the configuration:
$caddy_out"
systemctl enable caddy >/dev/null
systemctl reload caddy 2>/dev/null || systemctl restart caddy

# ---- Health check ----------------------------------------------------------------------------

echo "==> Health check"
# Every request has a time limit: a module that starts on demand has its port open even when its
# service can't start (systemd holds the request), so without one the installer would wait forever.
for _ in $(seq 10); do
  if curl -fsS --max-time 15 -o /dev/null "http://127.0.0.1:$PORT/healthz" 2>/dev/null; then
    host=${URL#https://}
    host=${host%%[:/]*}
    code=$(curl -sk --max-time 30 -o /dev/null -w '%{http_code}' --resolve "$host:$PUBLIC_PORT:127.0.0.1" "$URL/" || true)
    if [[ $code =~ ^[23] ]]; then
      echo "$MODULE ${VERSION:-} is running. Open: $URL"
      if [[ -n $ON_DEMAND ]]; then
        echo "It starts on demand: at the first visit, and it stops again once it has been idle a while."
      fi
    else
      # With a real domain, the certificate may still be on its way (or DNS not set up yet).
      echo "$MODULE is running on port $PORT, but $URL answered '$code' through Caddy. Check: journalctl -u caddy -n 50" >&2
      if [[ -n $SNIPPET && -z $LOCAL_MODE ]] && ! grep -qsF "import ${SNIPPET%/*}/" /etc/caddy/sites.d/*.caddy; then
        echo "No Caddy site imports ${SNIPPET%/*}/ yet. The site $SITE must have this line in its block:" >&2
        echo "    import ${SNIPPET%/*}/*.caddy" >&2
      fi
    fi
    if [[ $MODULE == heimdall ]] && ! runuser -u axis2-heimdall -- env STATE_DIRECTORY=/var/lib/axis2-heimdall \
      /usr/bin/node "$APP_DIR/dist/server/cli.js" list-admins | grep -q $'\t'; then
      echo "There is no admin yet. Make the first one: sudo heimdall create-admin"
    fi
    exit 0
  fi
  sleep 1
done
die "$MODULE did not answer on port $PORT. Check: journalctl -u $SERVICE -n 50"
