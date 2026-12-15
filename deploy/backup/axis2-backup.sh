#!/usr/bin/env bash
# Axis 2's nightly backup, run by axis2-backup.timer (or by hand: sudo systemctl start axis2-backup).
#
# 1. Copies every module's data into a staging folder: each SQLite database with SQLite's own
#    .backup (consistent while the module runs), then checked; every other file as it is.
#    Valhalla's own backups/ folder is left out: it only repeats its database.
# 2. Copies /etc/axis2 without any file only root can read: janus.key, Valhalla's API keys, the
#    mail passwords, PayPal's secret and this backup's own settings never leave the server.
# 3. Saves the staging folder as a snapshot in each repository (this server's disk, then pCloud
#    once rclone.conf has a token), and keeps 7 daily, 4 weekly and 12 monthly snapshots.
#    On Sundays it also checks each repository.
# 4. Reminds the owner (through the alert mail) when a key in /etc/axis2 has changed since the last
#    key backup, made by hand with keys.sh under a passphrase the server never sees.
#
# Exits non-zero if anything failed, so systemd runs axis2-backup-alert. A pCloud failure doesn't
# undo the local snapshot.
set -euo pipefail
# shellcheck source=deploy/backup/common.sh
source "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/common.sh"
require_root
umask 077

install -d -m 700 "$BACKUP_DIR"
exec 9>"$BACKUP_DIR/lock"
flock -n 9 || die "Another backup or restore is running ($BACKUP_DIR/lock)."

failed=()
rm -rf "$STAGE"
trap 'rm -rf "$STAGE"' EXIT
install -d -m 700 "$STAGE"

# ---- 1. Module data -------------------------------------------------------------------------

modules=0
for dir in "$STATE_ROOT"/axis2-*/; do
  dir=${dir%/}
  [[ -d $dir && ! -L $dir ]] || continue
  name=$(basename "$dir")
  [[ $name =~ ^axis2-[a-z0-9]+$ ]] || continue # skips axis2-<module>.before-restore-… folders
  modules=$((modules + 1))
  install -d -m 700 "$STAGE/$name"
  while IFS= read -r -d '' file; do
    rel=${file#"$dir"/}
    case "$rel" in
      *-journal | *-wal | *-shm) continue ;;
    esac
    [[ $name == axis2-valhalla && $rel == backups/* ]] && continue
    out="$STAGE/$name/$rel"
    install -d -m 700 "$(dirname "$out")"
    if [[ $rel == *.db ]]; then
      if ! sqlite3 "$file" ".timeout 30000" ".backup '$out'"; then
        echo "FAILED to copy the database $file" >&2
        failed+=("$name/$rel: copy")
        continue
      fi
      check=$(sqlite3 "$out" "PRAGMA integrity_check;" 2>&1 || true)
      if [[ $check != ok ]]; then
        echo "FAILED integrity check of the copy of $file: $check" >&2
        failed+=("$name/$rel: integrity")
      fi
    else
      cp -p "$file" "$out"
    fi
  done < <(find "$dir" -type f -print0)
  echo "copied $name"
done
((modules > 0)) || die "No /var/lib/axis2-* folders under $STATE_ROOT: nothing to back up."

# ---- 2. Settings, without secrets ----------------------------------------------------------

install -d -m 700 "$STAGE/etc-axis2"
if [[ -d $ETC_DIR ]]; then
  while IFS= read -r -d '' file; do
    rel=${file#"$ETC_DIR"/}
    install -d -m 700 "$(dirname "$STAGE/etc-axis2/$rel")"
    cp -p "$file" "$STAGE/etc-axis2/$rel"
  done < <(find "$ETC_DIR" -path "$CONF_DIR" -prune -o -type f -perm -o=r -print0)
  echo "copied $ETC_DIR (files only root can read are left out)"
fi

# ---- 3. Snapshots ---------------------------------------------------------------------------

repos=(local)
if pcloud_configured; then
  repos+=(pcloud)
else
  echo "pCloud is not set up yet ($RCLONE_CONFIG has no token): only this server's copy is made."
fi

sunday=$([[ $(date +%u) == 7 ]] && echo yes || echo no)
for name in "${repos[@]}"; do
  repo=$(repo_for "$name")
  echo "==> $name: $repo"
  if ! restic -r "$repo" backup --host "$SNAPSHOT_HOST" --tag "$SNAPSHOT_TAG" "$STAGE"; then
    failed+=("$name: backup")
    continue
  fi
  restic -r "$repo" forget --host "$SNAPSHOT_HOST" --tag "$SNAPSHOT_TAG" \
    --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune || failed+=("$name: forget")
  if [[ $sunday == yes ]]; then
    if [[ $name == local ]]; then
      restic -r "$repo" check || failed+=("$name: check")
    else
      restic -r "$repo" check --read-data-subset=5% || failed+=("$name: check")
    fi
  fi
done

# ---- 4. Keys: saved apart by keys.sh, under the owner's own passphrase -----------------------

if [[ ! -f $KEYS_HASH ]]; then
  echo "REMINDER: the keys in $ETC_DIR have no key backup yet. Run: sudo /opt/axis2/backup/keys.sh save" >&2
  failed+=("keys: never saved")
else
  # Lines only in one of the two lists name a key that is new, gone or changed.
  changed=$(diff <(cat "$KEYS_HASH") <(key_hashes) | awk '/^[<>]/ { print $3 }' | LC_ALL=C sort -u | xargs || true)
  if [[ -n $changed ]]; then
    echo "REMINDER: keys changed since the last key backup: $changed. Run: sudo /opt/axis2/backup/keys.sh save" >&2
    failed+=("keys: changed")
  fi
fi

if ((${#failed[@]})); then
  echo "Backup finished with errors or reminders: ${failed[*]}" >&2
  exit 1
fi
echo "Backup done: $modules modules, repositories: ${repos[*]}."
