#!/usr/bin/env bash
# Restore an encrypted backup on the VPS (uses the backup container tools).
# Usage: ./scripts/restore-backup.sh /path/to/20260101T120000Z.dump.age [target_db]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
ENC="${1:?encrypted dump path (.dump.age)}"
TARGET_DB="${2:-muse_relay_restored}"

if [[ ! -f .env ]]; then
  echo "missing .env — copy from .env.example first" >&2
  exit 1
fi

# shellcheck disable=SC1091
set -a && source .env && set +a

docker compose exec -T \
  -e PGHOST=postgres \
  -e PGPORT=5432 \
  -e PGUSER="${POSTGRES_USER:-muse}" \
  -e PGPASSWORD="${POSTGRES_PASSWORD}" \
  -e AGE_IDENTITY_FILE=/secrets/age.key \
  backup /usr/local/bin/restore.sh "/backups/$(basename "$ENC")" "$TARGET_DB"