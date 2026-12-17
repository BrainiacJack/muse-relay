#!/usr/bin/env bash
# Restore an age-encrypted pg_dump custom-format backup into Postgres.
# Usage: restore.sh <backup.dump.age> [target_db_name]
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "usage: $0 <backup.dump.age> [database_name]" >&2
  exit 1
fi

enc="$1"
db="${2:-${PGDATABASE:-muse_relay}}"
tmpdir="$(mktemp -d)"
trap 'rm -rf "$tmpdir"' EXIT

dec="${tmpdir}/restore.dump"
if [[ -n "${AGE_IDENTITY_FILE:-}" ]]; then
  age -d -i "$AGE_IDENTITY_FILE" -o "$dec" "$enc"
elif [[ -f /secrets/age.key ]]; then
  age -d -i /secrets/age.key -o "$dec" "$enc"
else
  echo "set AGE_IDENTITY_FILE or mount /secrets/age.key" >&2
  exit 1
fi

echo "[restore] recreating database ${db} on ${PGHOST:-localhost}..."
export PGHOST PGPORT PGUSER PGPASSWORD
psql -h "${PGHOST:-localhost}" -p "${PGPORT:-5432}" -U "$PGUSER" -d postgres -v ON_ERROR_STOP=1 <<SQL
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${db}' AND pid <> pg_backend_pid();
DROP DATABASE IF EXISTS "${db}";
CREATE DATABASE "${db}";
SQL

echo "[restore] pg_restore into ${db}..."
pg_restore -h "${PGHOST:-localhost}" -p "${PGPORT:-5432}" -U "$PGUSER" -d "$db" --no-owner --no-privileges "$dec"
echo "[restore] done."