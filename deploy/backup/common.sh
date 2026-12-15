# Shared by Axis 2's backup scripts (sourced, not run). How backups work: README.md, "Backups".
#
# Two restic repositories hold the same nightly snapshots, each on its own:
#   local    /var/backups/axis2/restic            this server's disk
#   pcloud   rclone:pcloud:axis2-restic           pCloud, through rclone, once rclone.conf has a token
# Both use the password in /etc/axis2/backup/restic.password. Without it no backup can be read.
#
# The AXIS2_* variables exist for testing as a normal user; on a server they are left unset.

# shellcheck disable=SC2034 # the scripts that source this file use these
STATE_ROOT="${AXIS2_STATE_ROOT:-/var/lib}"         # where /var/lib/axis2-<module> live
ETC_DIR="${AXIS2_ETC:-/etc/axis2}"                 # Axis 2's settings
CONF_DIR="${AXIS2_BACKUP_CONF:-$ETC_DIR/backup}"   # the backup's own settings and secrets
BACKUP_DIR="${AXIS2_BACKUP_DIR:-/var/backups/axis2}"
STAGE="$BACKUP_DIR/staging"                        # what each snapshot holds, rebuilt every run
LOCAL_REPO="${AXIS2_LOCAL_REPO:-$BACKUP_DIR/restic}"
PCLOUD_REPO="${AXIS2_PCLOUD_REPO:-rclone:pcloud:axis2-restic}"
PCLOUD_KEYS="${AXIS2_PCLOUD_KEYS:-pcloud:axis2-keys}"   # the key backups (keys.sh), apart from restic
KEYS_HASH="$CONF_DIR/keys.sha256"                  # what the last key backup held, by sha256
SNAPSHOT_HOST=axis2
SNAPSHOT_TAG=nightly

export RESTIC_PASSWORD_FILE="$CONF_DIR/restic.password"
export RCLONE_CONFIG="$CONF_DIR/rclone.conf"
export RESTIC_CACHE_DIR="${AXIS2_RESTIC_CACHE:-/var/cache/axis2/restic}"
# AXIS2_EXTRA_PATH (tests only) comes first, so stand-ins replace the real restic and rclone.
export PATH=${AXIS2_EXTRA_PATH:+$AXIS2_EXTRA_PATH:}/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

die() {
  echo "$*" >&2
  exit 1
}

require_root() {
  [[ $EUID -eq 0 || -n ${AXIS2_BACKUP_TEST:-} ]] || die "Please run as root (sudo)."
}

# True once rclone.conf has a [pcloud] section with a token in it.
pcloud_configured() {
  [[ -r $RCLONE_CONFIG ]] &&
    grep -q '^\[pcloud\]' "$RCLONE_CONFIG" &&
    grep -Eq '^token[[:space:]]*=[[:space:]]*[^[:space:]]' "$RCLONE_CONFIG"
}

# The key files: every file in /etc/axis2 that others can't read (the nightly backup takes the
# rest), the backup's own restic.password and rclone.conf included. Paths relative to /etc/axis2.
key_files() {
  [[ -d $ETC_DIR ]] || return 0
  (cd "$ETC_DIR" && find . -type f ! -perm -o=r ! -path "./${KEYS_HASH#"$ETC_DIR"/}" -printf '%P\n' | LC_ALL=C sort)
}

# "<sha256>  <path>" for each key file, as keys.sha256 holds them.
key_hashes() {
  local files
  files=$(key_files)
  [[ -n $files ]] || return 0
  (cd "$ETC_DIR" && tr '\n' '\0' <<<"$files" | xargs -0 sha256sum)
}

# The repository a name stands for: local or pcloud.
repo_for() {
  case "$1" in
    local) echo "$LOCAL_REPO" ;;
    pcloud) echo "$PCLOUD_REPO" ;;
    *) die "Unknown repository '$1': local or pcloud." ;;
  esac
}
