#!/usr/bin/env bash
# Writes a throwaway .env and minimal secrets dirs for `docker compose config` / CI (no real credentials).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

ENV_FILE="${1:-$ROOT/.env}"
mkdir -p "$ROOT/secrets/rclone" "$ROOT/secrets/backup"
touch "$ROOT/secrets/rclone/rclone.conf"

{
  echo 'POSTGRES_PASSWORD=ci_postgres_0123456789abcdef'
  echo 'POSTGRES_USER=muse'
  echo 'POSTGRES_DB=muse_relay'
  echo 'MUSE_KEY=ci_muse_key_for_compose_validation_only'
  echo 'GROK_KEY=ci_grok_key_for_compose_validation_only'
  echo 'WEBHOOK_SECRET=ci_webhook_secret_for_compose_validation_only'
  echo 'POCKET_WEBHOOK_SECRET=ci_pocket_webhook_secret_for_compose_validation_only'
  echo 'PUBLIC_BASE_URL=http://127.0.0.1:3000'
  echo 'RELAY_HOST=relay.example.test'
  echo 'TRAEFIK_ENABLE=false'
  echo 'RCLONE_SKIP_UPLOAD=true'
  echo 'RCLONE_CONFIG_DIR=./secrets/rclone'
  echo 'AGE_KEY_FILE=./secrets/backup/age.key'
  echo 'AGE_RECIPIENT=age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqgzaqq8'
  echo 'POCKET_GDRIVE_TARGET=gdrive:Obsidian/llm-wiki/raw/Pocket'
  echo 'POCKET_SMOKE_GDRIVE_TARGET=localpocket:/tmp/pocket-smoke-gdrive'
  echo 'POCKET_SMOKE_UPLOAD_ROOT=./.smoke-secrets/pocket-upload'
} > "$ENV_FILE"

chmod 600 "$ENV_FILE"