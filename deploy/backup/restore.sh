#!/usr/bin/env bash
# Restores one module's data from an Axis 2 backup, or lists the snapshots. Root only.
#
#   sudo /opt/axis2/backup/restore.sh --list [--from pcloud]
#   sudo /opt/axis2/backup/restore.sh <module> [snapshot] [--from local|pcloud]
#   sudo /opt/axis2/backup/restore.sh config [snapshot] [--from local|pcloud]
#
# <module> is its name in deploy/modules.conf (loggbok, janus, …); snapshot defaults to the latest.
# A module is stopped, its current folder is moved aside to
# /var/lib/axis2-<module>.before-restore-<YYYY-MM-DD-HHMM> (never deleted), the snapshot's folder
# takes its place, and the module is started again. Janus's data still needs the same janus.key.
#
# "config" restores /etc/axis2's settings into a folder under /var/backups/axis2 and prints where:
# copy back what you need by hand. The installer writes most of them again anyway.
set -euo pipefail
# shellcheck source=deploy/backup/common.sh
source "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/common.sh"
require_root
umask 077

usage() { die "Usage: $0 --list [--from local|pcloud]  |  $0 <module>|config [snapshot] [--from local|pcloud]"; }

from=local
args=()
while (($#)); do
  case "$1" in
    --from)
      [[ $# -ge 2 ]] || usage
      from=$2
      shift 2
      ;;
    -h | --help) usage ;;
    *)
      args+=("$1")
      shift
      ;;
  esac
done
((${#args[@]})) || usage
repo=$(repo_for "$from")
[[ $from == local ]] || pcloud_configured || die "pCloud is not set up: $RCLONE_CONFIG has no token."

if [[ ${args[0]} == --list ]]; then
  exec restic -r "$repo" snapshots --host "$SNAPSHOT_HOST" --tag "$SNAPSHOT_TAG"
fi

what=${args[0]}
snapshot=${args[1]:-latest}
[[ $what =~ ^[a-z0-9]+$ ]] || usage
((${#args[@]} <= 2)) || usage
if [[ $what == config ]]; then
  part=etc-axis2
else
  part=axis2-$what
  systemctl cat "$part.service" >/dev/null 2>&1 || die "There is no service $part: is '$what' an installed module?"
fi

exec 9>"$BACKUP_DIR/lock"
flock -n 9 || die "A backup or restore is running ($BACKUP_DIR/lock). Try again when it ends."

stamp=$(date +%Y-%m-%d-%H%M)
tmp="$BACKUP_DIR/restore-$stamp"
[[ ! -e $tmp ]] || die "$tmp already exists; wait a minute or remove it."
echo "==> Restoring $part from snapshot $snapshot ($from) into $tmp"
restic -r "$repo" restore "$snapshot" --host "$SNAPSHOT_HOST" --tag "$SNAPSHOT_TAG" \
  --target "$tmp" --include "$STAGE/$part"
restored="$tmp$STAGE/$part"
[[ -d $restored ]] || die "The snapshot has no $part. Nothing was changed; $tmp can be removed."

if [[ $what == config ]]; then
  echo "Settings restored to $restored"
  echo "Nothing in $ETC_DIR was changed. Copy back what you need, then remove $tmp."
  exit 0
fi

live="$STATE_ROOT/$part"
aside="$live.before-restore-$stamp"
echo
echo "This stops $part, moves $live to $aside,"
echo "and puts the data from snapshot $snapshot in its place."
read -r -p "Type yes to go on: " answer
[[ $answer == yes ]] || die "Nothing was changed. The restored copy is in $restored."

# A module that starts on demand would be started again by the next visit: its socket stops too.
on_demand=""
systemctl cat "$part.socket" >/dev/null 2>&1 && on_demand=1
if [[ -n $on_demand ]]; then
  systemctl stop "$part.socket" "$part"
else
  systemctl stop "$part"
fi
if [[ -e $live ]]; then mv "$live" "$aside"; fi
mv "$restored" "$live"
chown -R "$part:$part" "$live"
chmod 700 "$live"
rm -rf "$tmp"
if [[ -n $on_demand ]]; then
  systemctl start "$part.socket"
  echo "$part starts again at its next visit."
else
  systemctl start "$part"
  systemctl --no-pager --lines=0 status "$part" || true
fi
echo
echo "Restored $part from snapshot $snapshot."
[[ -e $aside ]] && echo "The data it replaced is in $aside: remove it when you're sure."
exit 0
