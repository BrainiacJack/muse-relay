#!/usr/bin/env bash
# Builds the Compose stack, runs API smoke tests, one backup, and restore into a fresh DB.
# Does not call external webhooks or Google Drive (RCLONE_SKIP_UPLOAD=true).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
. "$ROOT/scripts/lib.sh"

SECRETS_DIR="$ROOT/.smoke-secrets"
mkdir -p "$SECRETS_DIR/backup" "$SECRETS_DIR/rclone"
chmod 700 "$SECRETS_DIR"
touch "$SECRETS_DIR/rclone/rclone.conf"

if [[ ! -f "$SECRETS_DIR/backup/age.key" ]]; then
  age-keygen -o "$SECRETS_DIR/backup/age.key" >/dev/null
fi
AGE_RECIPIENT="$(age-keygen -y "$SECRETS_DIR/backup/age.key")"

# Minimal .env for smoke (never committed).
ENV_FILE="$SECRETS_DIR/.env"
cat > "$ENV_FILE" <<EOF
POSTGRES_PASSWORD=smoke_pg_$(openssl rand -hex 8)
POSTGRES_USER=muse
POSTGRES_DB=muse_relay
MUSE_KEY=smoke_muse_$(openssl rand -hex 16)
GROK_KEY=smoke_grok_$(openssl rand -hex 16)
WEBHOOK_SECRET=smoke_wh_$(openssl rand -hex 16)
PUBLIC_BASE_URL=http://127.0.0.1:3000
AGE_RECIPIENT=${AGE_RECIPIENT}
RCLONE_SKIP_UPLOAD=true
RCLONE_CONFIG_DIR=${SECRETS_DIR}/rclone
AGE_KEY_FILE=${SECRETS_DIR}/backup/age.key
EOF

export MUSE_RELAY_ENV_FILE="$SECRETS_DIR/muse-relay.env"
compose() {
  docker compose --env-file "$ENV_FILE" -f docker-compose.yml -f docker-compose.smoke.yml "$@"
}

cp "$ENV_FILE" "$ROOT/.env"
cleanup_env() { rm -f "$ROOT/.env"; }
trap cleanup_env EXIT

log "building and starting stack..."
compose down -v --remove-orphans 2>/dev/null || true
compose up -d --build --wait

set -a
# shellcheck source=/dev/null
. "$ENV_FILE"
set +a
export MUSE_RELAY_URL="http://127.0.0.1:${RELAY_PORT:-3000}"
export MUSE_RELAY_MUSE_KEY="$MUSE_KEY"
export MUSE_RELAY_GROK_KEY="$GROK_KEY"
export MUSE_RELAY_DATABASE_URL="postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@127.0.0.1:5433/${POSTGRES_DB}"

write_env MUSE_RELAY_URL "$MUSE_RELAY_URL"
write_env MUSE_RELAY_MUSE_KEY "$MUSE_KEY"
write_env MUSE_RELAY_GROK_KEY "$GROK_KEY"
write_env MUSE_RELAY_DATABASE_URL "$MUSE_RELAY_DATABASE_URL"

log "waiting for relay health..."
for _ in $(seq 1 40); do
  if curl -sf "$MUSE_RELAY_URL/health" | grep -q '"status":"ok"'; then break; fi
  sleep 2
done
curl -sf "$MUSE_RELAY_URL/health" | grep -q '"database":"up"' || die "relay health check failed"

log "API smoke tests..."
MUSE_RELAY_ENV_FILE="$MUSE_RELAY_ENV_FILE" "$ROOT/smoke-test.sh"

log "running one backup cycle..."
compose exec -T backup /usr/local/bin/run-backup.sh

DUMP="$(compose exec -T backup bash -c 'ls -1t /backups/*.dump.age | head -1')"
[ -n "$DUMP" ] || die "no backup file produced"
log "backup artifact: $DUMP"

log "restore into disposable database muse_relay_restore..."
compose exec -T \
  -e PGDATABASE=muse_relay_restore \
  -e AGE_IDENTITY_FILE=/secrets/age.key \
  backup /usr/local/bin/restore.sh "$DUMP" muse_relay_restore

compose exec -T postgres psql -U muse -d muse_relay_restore -tAc "SELECT count(*) FROM threads" | grep -qE '^[0-9]+$' \
  && log "restore verification: threads table readable" \
  || die "restore verification failed"

log "smoke test complete — tearing down"
compose down -v
log "PASS docker-smoke-test"