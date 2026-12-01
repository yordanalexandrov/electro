#!/usr/bin/env bash
# Backs up the SQLite database on homesrv (spec #27, §4.6): `sqlite3 .backup` into
# ~/electro/backups/electro-<UTC time>.db and keeps the newest 14. It runs on the
# host while the container is up; .backup reads a consistent copy, WAL included.
# The systemd user timer in scripts/systemd/ runs it every night, then the cleanup.
#
#   scripts/backup.sh       # DB_FILE, BACKUP_DIR and BACKUP_KEEP override the defaults
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
db=${DB_FILE:-$root/data/electro.db}
dir=${BACKUP_DIR:-$root/backups}
keep=${BACKUP_KEEP:-14}

command -v sqlite3 >/dev/null || { echo "backup: няма sqlite3 (sudo apt install sqlite3)." >&2; exit 1; }
[ -f "$db" ] || { echo "backup: няма база $db." >&2; exit 1; }
mkdir -p "$dir"

file=$dir/electro-$(date -u +%Y%m%dT%H%M%SZ).db
# under a temporary name until it is checked, so a half-made file never counts as a backup
sqlite3 "$db" ".backup '$file.part'"
check=$(sqlite3 "$file.part" 'PRAGMA integrity_check')
if [ "$check" != ok ]; then
  rm -f "$file.part"
  echo "backup: копието не минава integrity_check: $check" >&2
  exit 1
fi
mv "$file.part" "$file"
echo "backup: $file ($(du -h "$file" | cut -f1))"

# the names sort by time; only electro-<time>.db count, not restore.sh's before-restore-*.db
mapfile -t old < <(find "$dir" -maxdepth 1 -name 'electro-[0-9]*.db' | sort -r | tail -n +"$((keep + 1))")
if [ ${#old[@]} -gt 0 ]; then
  rm -- "${old[@]}"
  echo "backup: изтрити ${#old[@]} стари backup-а"
fi
