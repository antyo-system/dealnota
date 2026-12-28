#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is required" >&2
  exit 1
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$OUT_DIR"
OUT_FILE="$OUT_DIR/dealnota-$STAMP.sql"

pg_dump --no-owner --no-acl "$DATABASE_URL" > "$OUT_FILE"
echo "$OUT_FILE"
