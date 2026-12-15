#!/usr/bin/env bash
# Installs or updates Axis 2's nightly backup on Debian 13. Safe to re-run.
#
#   sudo bash deploy/backup/install.sh
#
# Installs restic, rclone, sqlite3 and gnupg; copies the scripts to /opt/axis2/backup and the units to
# /etc/systemd/system; makes /etc/axis2/backup with the restic password (once, never replaced),
# an empty notify file and an rclone.conf to fill in; makes each repository that is missing; and
# starts axis2-backup.timer. How backups work, and the steps by hand: README.md, "Backups".
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy/backup/common.sh
source "$HERE/common.sh"
[[ $EUID -eq 0 ]] || die "Please run as root (sudo)."
APP_DIR=/opt/axis2/backup
UNITS=(axis2-backup.service axis2-backup.timer axis2-backup-alert.service)

echo "==> Packages: restic, rclone, sqlite3, gnupg"
apt-get install -y -q restic rclone sqlite3 gnupg >/dev/null
echo "    $(restic version | head -n 1)"
echo "    $(rclone version | head -n 1)"

echo "==> Scripts in $APP_DIR, units in /etc/systemd/system"
install -d -m 755 "$APP_DIR"
install -m 644 "$HERE/common.sh" "$APP_DIR/common.sh"
for script in axis2-backup.sh restore.sh alert.sh keys.sh; do
  install -m 755 "$HERE/$script" "$APP_DIR/$script"
done
for unit in "${UNITS[@]}"; do
  install -m 644 "$HERE/$unit" "/etc/systemd/system/$unit"
done
systemctl daemon-reload

echo "==> Settings in $CONF_DIR"
install -d -m 700 "$CONF_DIR" "$BACKUP_DIR" "$RESTIC_CACHE_DIR"
new_password=no
if [[ ! -s $RESTIC_PASSWORD_FILE ]]; then
  (umask 077 && head -c 32 /dev/urandom | base64 | tr -d '\n=' >"$RESTIC_PASSWORD_FILE")
  new_password=yes
fi
chmod 600 "$RESTIC_PASSWORD_FILE"
if [[ ! -e $CONF_DIR/notify ]]; then
  (umask 077 && printf '# The address told when a backup fails, alone on one line, e.g. postmaster@gansoazul.com.br\n' >"$CONF_DIR/notify")
fi
if [[ ! -e $RCLONE_CONFIG ]]; then
  (umask 077 && cat >"$RCLONE_CONFIG" <<'EOF'
# pCloud for Axis 2's backups. Replace this file with the [pcloud] section that
# "rclone config show pcloud" prints on the computer where you signed in (README.md, "Backups").
# Until it has a token, backups stay on this server only.
[pcloud]
type = pcloud
hostname = api.pcloud.com
token =
EOF
  )
fi
chmod 600 "$CONF_DIR/notify" "$RCLONE_CONFIG"

# Makes a repository unless it is there. restic's exit code 10 means "no repository here".
ensure_repo() {
  local name=$1 repo code=0
  repo=$(repo_for "$name")
  restic -r "$repo" cat config >/dev/null 2>&1 || code=$?
  case $code in
    0) echo "    $name: $repo is there" ;;
    10)
      echo "    $name: making $repo"
      restic -r "$repo" init
      ;;
    *)
      echo "    $name: can't reach $repo (restic exit code $code). The nightly run will say why." >&2
      return 1
      ;;
  esac
}

echo "==> Repositories"
ensure_repo local
if pcloud_configured; then
  ensure_repo pcloud || true
else
  echo "    pcloud: not set up yet ($RCLONE_CONFIG has no token); backups stay on this server."
fi

echo "==> Nightly timer"
systemctl enable --now axis2-backup.timer >/dev/null
systemctl list-timers axis2-backup.timer --no-pager | head -n 2

if [[ $new_password == yes ]]; then
  cat <<EOF

=====================================================================================
  The backups' password, made just now. Keep it OFF this server (KeePassXC on your
  computer, or on paper), next to janus.key and Valhalla's API keys. Without it, no
  backup can ever be read, even from pCloud. It is in $RESTIC_PASSWORD_FILE
  and will not be shown again.

      $(cat "$RESTIC_PASSWORD_FILE")
=====================================================================================
EOF
fi

grep -Eqv '^[[:space:]]*(#|$)' "$CONF_DIR/notify" ||
  echo "Next: put the address to tell about failures in $CONF_DIR/notify (sudo vim $CONF_DIR/notify)."
pcloud_configured ||
  echo "Next: set up pCloud in $RCLONE_CONFIG, then run this installer again (README.md, \"Backups\")."
[[ -f $KEYS_HASH ]] ||
  echo "Next: back up the keys under a passphrase of your own: sudo $APP_DIR/keys.sh save"
echo "Run a backup now with: sudo systemctl start axis2-backup && sudo journalctl -u axis2-backup -f"
