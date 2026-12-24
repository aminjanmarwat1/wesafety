#!/usr/bin/env bash
# Backs up the TST Partner database (consistent snapshot, no table locks) and the uploaded files.
#
#   api/deploy/backup-db.sh                     # uses api/.env
#   BACKUP_DIR=/srv/backups KEEP_DAYS=30 api/deploy/backup-db.sh
#
# Writes <db>-<stamp>.sql.gz and uploads-<stamp>.tar.gz to BACKUP_DIR (default
# api/storage/backups, which the web server never serves). Old backups are only removed when
# KEEP_DAYS is set (> 0), and only files this script wrote. Copy backups off the server too —
# see api/deploy/README.md. The password goes through a temporary option file, never the
# command line, so it doesn't show up in the process list.
set -euo pipefail

APP="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE="$APP/api/.env"
BACKUP_DIR="${BACKUP_DIR:-$APP/api/storage/backups}"
KEEP_DAYS="${KEEP_DAYS:-0}"

env_get() {
  sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

DB_HOST="$(env_get DB_HOST)"; DB_PORT="$(env_get DB_PORT)"
DB_NAME="$(env_get DB_DATABASE)"
# A read-only backup account can be used instead of the app account.
DB_USER="${BACKUP_DB_USER:-$(env_get DB_USERNAME)}"
DB_PASS="${BACKUP_DB_PASSWORD:-$(env_get DB_PASSWORD)}"
[ -n "$DB_NAME" ] || { echo "DB_DATABASE is not set in $ENV_FILE" >&2; exit 2; }

umask 077
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
CNF="$(mktemp)"
trap 'rm -f "$CNF"' EXIT
printf '[client]\nhost=%s\nport=%s\nuser=%s\npassword="%s"\n' \
  "${DB_HOST:-127.0.0.1}" "${DB_PORT:-3306}" "$DB_USER" "${DB_PASS//\"/\\\"}" > "$CNF"

OUT="$BACKUP_DIR/$DB_NAME-$STAMP.sql.gz"
mysqldump --defaults-extra-file="$CNF" --single-transaction --quick --routines --triggers \
  --hex-blob --default-character-set=utf8mb4 --no-tablespaces "$DB_NAME" | gzip -9 > "$OUT.part"
mv "$OUT.part" "$OUT"

UPL="$BACKUP_DIR/uploads-$STAMP.tar.gz"
tar -czf "$UPL" -C "$APP/api/storage" uploads

if [ "$KEEP_DAYS" -gt 0 ]; then
  find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "$DB_NAME-*.sql.gz" -o -name 'uploads-*.tar.gz' \) \
    -mtime +"$KEEP_DAYS" -delete
fi
echo "$(date '+%F %T') backup written: $OUT ($(du -h "$OUT" | cut -f1)), $UPL"
