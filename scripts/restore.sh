#!/usr/bin/env bash
# Puts a backup from scripts/backup.sh back as the database on homesrv (spec #27, §4.6).
# Without an argument it lists the backups, newest first. With one it stops the
# container, keeps the current database as backups/before-restore-<UTC time>.db,
# copies the backup in its place and starts the container again, also when a step
# in between fails.
#
#   scripts/restore.sh                              # list
#   scripts/restore.sh electro-20261201T033000Z.db  # a name in backups/ or a path
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
db=${DB_FILE:-$root/data/electro.db}
dir=${BACKUP_DIR:-$root/backups}
port=18097

if [ $# -eq 0 ]; then
  echo "restore: backup-и в $dir (най-новият е първи):"
  if [ -d "$dir" ]; then
    find "$dir" -maxdepth 1 -name 'electro-[0-9]*.db' -printf '%f\n' | sort -r
    find "$dir" -maxdepth 1 -name 'before-restore-*.db' -printf '%f\n' | sort -r
  fi
  echo "restore: пусни scripts/restore.sh <име>"
  exit 0
fi

file=$1
[ -f "$file" ] || file=$dir/$1
[ -f "$file" ] || { echo "restore: няма backup $1." >&2; exit 1; }
command -v sqlite3 >/dev/null || { echo "restore: няма sqlite3 (sudo apt install sqlite3)." >&2; exit 1; }
check=$(sqlite3 "$file" 'PRAGMA integrity_check')
[ "$check" = ok ] || { echo "restore: $file не минава integrity_check: $check" >&2; exit 1; }

cd "$root"
echo "restore: спирам контейнера"
docker compose stop electro
# whatever happens from here on, the container runs again at the end
trap 'docker compose start electro' EXIT

if [ -f "$db" ]; then
  mkdir -p "$dir"
  kept=$dir/before-restore-$(date -u +%Y%m%dT%H%M%SZ).db
  # .backup and not cp: it takes in what is still in the WAL
  sqlite3 "$db" ".backup '$kept'"
  echo "restore: текущата база е запазена в $kept"
fi
# copied next to it first, so a failed copy leaves the current database in place
cp "$file" "$db.restore"
rm -f "$db-wal" "$db-shm"
mv "$db.restore" "$db"
echo "restore: $file → $db"

trap - EXIT
docker compose start electro
for _ in $(seq 30); do
  if body=$(curl -fsS --max-time 5 "http://127.0.0.1:$port/api/health" 2>/dev/null) && [[ $body == *'"ok":true'* ]]; then
    echo "restore: /api/health → $body"
    exit 0
  fi
  sleep 2
done
echo "restore: сървърът не отговаря на /api/health; виж docker compose logs electro." >&2
exit 1
