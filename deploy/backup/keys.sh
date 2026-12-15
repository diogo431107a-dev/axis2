#!/usr/bin/env bash
# Backs up Axis 2's keys and passwords under a passphrase only the owner knows. Root only.
#
#   sudo /opt/axis2/backup/keys.sh save              encrypt the keys and put them in pCloud
#   sudo /opt/axis2/backup/keys.sh list              the key backups in pCloud
#   sudo /opt/axis2/backup/keys.sh restore [name|file]   open one (default: the newest)
#
# The keys are every file in /etc/axis2 that others can't read: janus.key, Valhalla's API keys,
# PayPal's secret, the mail passwords, and the backup's own restic.password and rclone.conf. The
# nightly backup never holds them, because its password has to live on this server. Here the
# passphrase is typed each time and never stored, so a copy in pCloud is useless without it.
#
# Each save is one file, pcloud:axis2-keys/axis2-keys-<YYYY-MM-DD-HHMM>.tar.gpg, never replaced.
# It is a tar archive encrypted with OpenPGP (gpg --symmetric, AES-256), so any computer can open
# it without this server: gpg -d axis2-keys-….tar.gpg | tar -x  (Gpg4win on Windows).
# Restoring never writes /etc/axis2: the files go into a new folder, and you copy back what you need.
set -euo pipefail
# shellcheck source=deploy/backup/common.sh
source "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/common.sh"
require_root
umask 077

RESTORE_ROOT="${AXIS2_KEYS_RESTORE_ROOT:-/root}"
NAME_RE='^axis2-keys-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{4}\.tar\.gpg$'

usage() { die "Usage: $0 save | list | restore [name|file]"; }

# gpg in a folder of its own, removed afterwards with its agent, so nothing remembers the passphrase.
GPG_HOME=""
WORK=""
cleanup() {
  if [[ -n $GPG_HOME ]]; then
    gpgconf --homedir "$GPG_HOME" --kill gpg-agent >/dev/null 2>&1 || true
    rm -rf "$GPG_HOME"
  fi
  if [[ -n $WORK ]]; then rm -rf "$WORK"; fi
}
trap cleanup EXIT
start_gpg() {
  GPG_HOME=$(mktemp -d)
  chmod 700 "$GPG_HOME"
}
# gpg_with <passphrase> <gpg arguments…>: the passphrase goes through a pipe, never a file.
gpg_with() {
  local pass=$1
  shift
  gpg --homedir "$GPG_HOME" --batch --quiet --pinentry-mode loopback --no-symkey-cache \
    --passphrase-fd 3 "$@" 3< <(printf '%s' "$pass")
}

# Reads a passphrase from the terminal without showing it (or a line from stdin, for tests).
ask() {
  local answer
  if [[ -t 0 ]]; then
    read -rs -p "$1" answer
    echo >&2
  else
    IFS= read -r answer || true
  fi
  printf '%s' "$answer"
}

need_pcloud() {
  pcloud_configured || die "pCloud is not set up: $RCLONE_CONFIG has no token (README.md, \"Backups\")."
}

# The key backups in pCloud, oldest first (their names sort by date).
remote_names() {
  rclone lsf --files-only "$PCLOUD_KEYS" 2>/dev/null | grep -E "$NAME_RE" | LC_ALL=C sort || true
}

save() {
  need_pcloud
  local files count pass again name file listed size
  files=$(key_files)
  [[ -n $files ]] || die "No key files in $ETC_DIR: nothing to save."
  count=$(wc -l <<<"$files")
  echo "These $count files will be saved (names only; their contents are never shown):"
  sed 's/^/  /' <<<"$files"
  echo
  echo "Choose a passphrase of 12 characters or more. Keep it OFF this server: in KeePassXC on your"
  echo "computer and on paper, never in Janus (Janus needs these keys). Without it, this backup is lost."
  pass=$(ask "Passphrase: ")
  ((${#pass} >= 12)) || die "That passphrase is shorter than 12 characters. Nothing was saved."
  again=$(ask "Again: ")
  [[ $pass == "$again" ]] || die "The two passphrases differ. Nothing was saved."

  name="axis2-keys-$(date +%Y-%m-%d-%H%M).tar.gpg"
  if remote_names | grep -qxF "$name"; then die "$name is already in pCloud: wait a minute and run this again."; fi
  install -d -m 700 "$BACKUP_DIR"
  WORK=$(mktemp -d "$BACKUP_DIR/keys-XXXXXX")
  file="$WORK/$name"
  start_gpg

  echo "==> Encrypting"
  tr '\n' '\0' <<<"$files" | tar -C "$ETC_DIR" --null -T - --sort=name -cf - |
    gpg_with "$pass" --symmetric --rfc4880 --cipher-algo AES256 \
      --s2k-mode 3 --s2k-digest-algo SHA512 --s2k-count 65011712 --compress-algo none -o "$file"

  echo "==> Checking that it opens with that passphrase"
  listed=$(gpg_with "$pass" --decrypt "$file" | tar -tf - | LC_ALL=C sort)
  [[ $listed == "$files" ]] || die "The encrypted file doesn't hold the files it should. Nothing was uploaded."

  echo "==> Uploading to $PCLOUD_KEYS/$name"
  rclone copyto "$file" "$PCLOUD_KEYS/$name"
  size=$(rclone lsl "$PCLOUD_KEYS/$name" 2>/dev/null | awk 'NR == 1 { print $1 }')
  [[ $size == "$(stat -c %s "$file")" ]] ||
    die "pCloud holds ${size:-no} bytes of $name instead of $(stat -c %s "$file"). Run this again."

  (umask 077 && key_hashes >"$KEYS_HASH")
  echo
  echo "Saved $count files to $PCLOUD_KEYS/$name."
  echo "The nightly backup will remind you when a key changes, so you can save them again."
}

list() {
  need_pcloud
  local names
  names=$(remote_names)
  [[ -n $names ]] || {
    echo "No key backups in $PCLOUD_KEYS yet. Make one with: sudo $0 save"
    return 0
  }
  rclone lsl "$PCLOUD_KEYS" | awk '{ print $4, $1 " bytes" }' | grep -E '^axis2-keys-' | LC_ALL=C sort -r
}

restore() {
  local which=${1:-} file pass dest
  WORK=$(mktemp -d)
  if [[ -n $which && -f $which ]]; then
    file=$which
  else
    need_pcloud
    if [[ -z $which ]]; then which=$(remote_names | tail -n 1); fi
    [[ -n $which ]] || die "No key backups in $PCLOUD_KEYS."
    [[ $which =~ $NAME_RE ]] || die "'$which' is neither a file here nor a key backup's name (see: $0 list)."
    echo "==> Downloading $PCLOUD_KEYS/$which"
    file="$WORK/$which"
    rclone copyto "$PCLOUD_KEYS/$which" "$file"
  fi

  pass=$(ask "Passphrase for $(basename "$file"): ")
  dest="$RESTORE_ROOT/axis2-keys-restore-$(date +%Y-%m-%d-%H%M%S)"
  [[ ! -e $dest ]] || die "$dest already exists: wait a second and run this again."
  install -d -m 700 "$dest"
  start_gpg
  if ! gpg_with "$pass" --decrypt "$file" | tar -C "$dest" -xf -; then
    rm -rf "$dest"
    die "Couldn't open it: wrong passphrase, or a damaged file. Nothing was written."
  fi
  echo
  echo "Opened into $dest:"
  (cd "$dest" && find . -type f -printf '  %P\n' | LC_ALL=C sort)
  echo
  echo "Nothing in $ETC_DIR was changed. To put a key back, for example janus.key:"
  echo "  sudo cp -p $dest/janus.key $ETC_DIR/ && sudo systemctl restart axis2-janus"
  echo "Remove $dest when you're done: it holds every key, unencrypted."
}

case "${1:-}" in
  save)
    (($# == 1)) || usage
    save
    ;;
  list)
    (($# == 1)) || usage
    list
    ;;
  restore)
    (($# <= 2)) || usage
    restore "${2:-}"
    ;;
  *) usage ;;
esac
