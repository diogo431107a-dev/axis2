#!/usr/bin/env bash
# Mails the end of the backup's log when axis2-backup fails or has a reminder (OnFailure=).
# The address is the one line in /etc/axis2/backup/notify. Sent through this server's own Postfix.
set -euo pipefail
# shellcheck source=deploy/backup/common.sh
source "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/common.sh"
require_root

to=$(grep -Ev '^[[:space:]]*(#|$)' "$CONF_DIR/notify" 2>/dev/null | head -n 1 | tr -d '[:space:]' || true)
if [[ ! $to =~ ^[^@[:space:]]+@[^@[:space:]]+$ ]]; then
  echo "axis2-backup needs attention, and $CONF_DIR/notify has no address to tell." >&2
  exit 0
fi
host=$(hostname -f 2>/dev/null || hostname)

{
  printf 'To: %s\n' "$to"
  printf 'From: Axis 2 backup <root@%s>\n' "$host"
  printf 'Subject: Axis 2 backup needs attention on %s, %s\n' "$host" "$(date '+%Y-%m-%d %H:%M')"
  printf 'Content-Type: text/plain; charset=utf-8\n\n'
  printf 'The nightly backup of Axis 2 failed, or has a reminder for you. The end of its log:\n\n'
  journalctl -u axis2-backup.service -n 50 --no-pager -o short-iso 2>&1 || true
  printf '\nSee it all with: sudo journalctl -u axis2-backup\nRun it again with: sudo systemctl start axis2-backup\n'
} | /usr/sbin/sendmail -t
echo "Told $to that the backup needs attention."
