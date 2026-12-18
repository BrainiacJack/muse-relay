#!/usr/bin/env bash
# Pocket webhook + uploader smoke test (local rclone "localpocket" remote — no live Drive).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
. "$ROOT/scripts/lib.sh"

SECRETS_DIR="$ROOT/.smoke-secrets"
POCKET_UPLOAD="$SECRETS_DIR/pocket-upload"
mkdir -p "$SECRETS_DIR/backup" "$SECRETS_DIR/rclone" "$POCKET_UPLOAD"
chmod 700 "$SECRETS_DIR"

if [[ ! -f "$SECRETS_DIR/backup/age.key" ]]; then
  age-keygen -o "$SECRETS_DIR/backup/age.key" >/dev/null
fi
AGE_RECIPIENT="$(age-keygen -y "$SECRETS_DIR/backup/age.key")"

POCKET_SECRET="smoke_pocket_wh_$(openssl rand -hex 16)"
cat > "$SECRETS_DIR/rclone/rclone.conf" <<EOF
[localpocket]
type = local
noclone = true
EOF

ENV_FILE="$SECRETS_DIR/.env"
cat > "$ENV_FILE" <<EOF
POSTGRES_PASSWORD=smoke_pg_$(openssl rand -hex 8)
POSTGRES_USER=muse
POSTGRES_DB=muse_relay
MUSE_KEY=smoke_muse_$(openssl rand -hex 16)
GROK_KEY=smoke_grok_$(openssl rand -hex 16)
WEBHOOK_SECRET=smoke_wh_$(openssl rand -hex 16)
POCKET_WEBHOOK_SECRET=${POCKET_SECRET}
PUBLIC_BASE_URL=http://127.0.0.1:3000
AGE_RECIPIENT=${AGE_RECIPIENT}
RCLONE_SKIP_UPLOAD=true
RCLONE_CONFIG_DIR=${SECRETS_DIR}/rclone
AGE_KEY_FILE=${SECRETS_DIR}/backup/age.key
POCKET_SMOKE_GDRIVE_TARGET=localpocket:/tmp/pocket-smoke-gdrive
POCKET_SMOKE_UPLOAD_ROOT=${POCKET_UPLOAD}
POCKET_TIMEZONE=UTC
POCKET_RCLONE_SKIP_UPLOAD=false
EOF

export POCKET_SMOKE_GDRIVE_TARGET="localpocket:/tmp/pocket-smoke-gdrive"
export POCKET_SMOKE_UPLOAD_ROOT="$POCKET_UPLOAD"

compose() {
  docker compose --env-file "$ENV_FILE" -f docker-compose.yml -f docker-compose.smoke.yml "$@"
}

BODY1_FILE=""
BODY2_FILE=""
cleanup_body_files() { rm -f "${BODY1_FILE:-}" "${BODY2_FILE:-}"; }

cp "$ENV_FILE" "$ROOT/.env"
cleanup_env() { rm -f "$ROOT/.env"; cleanup_body_files; }
trap cleanup_env EXIT

rm -rf "$POCKET_UPLOAD"/*
log "starting stack (relay + pocket-uploader)..."
compose down -v --remove-orphans 2>/dev/null || true
compose up -d --build --wait

BASE="http://127.0.0.1:${RELAY_PORT:-3000}"
for _ in $(seq 1 40); do
  curl -sf "$BASE/health" | grep -q '"status":"ok"' && break
  sleep 2
done

sign_headers() {
  local body_file="$1"
  POCKET_SECRET="$POCKET_SECRET" BODY_FILE="$body_file" node <<'NODE'
const crypto = require('crypto');
const fs = require('fs');
const secret = process.env.POCKET_SECRET;
const body = fs.readFileSync(process.env.BODY_FILE, 'utf8');
const ts = String(Date.now());
const sig = crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
console.log(ts);
console.log(sig);
NODE
}

POCKET_ID="rec_smoke_$(openssl rand -hex 4)"
RECORD_AT="2026-03-10T15:00:00.000Z"
TITLE="Smoke-Pocket-Recording"
BODY1_FILE="$(mktemp)"
BODY2_FILE="$(mktemp)"

OUT_FILE="$BODY1_FILE" ID="$POCKET_ID" TITLE="$TITLE" AT="$RECORD_AT" node <<'NODE'
const fs = require('fs');
const { ID: id, TITLE: title, AT: at, OUT_FILE: out } = process.env;
const p = {
  event: 'summary.completed',
  timestamp: '2026-03-10T16:00:00.000Z',
  recording: { id, title, recordingAt: at },
  summarizations: {
    s1: {
      v2: {
        summary: { markdown: '## Summary\n\nHello from smoke test.' },
        actionItems: { actionItems: [{ title: 'Follow up', isCompleted: false }] },
        mindMap: { nodes: [{ id: 'r', label: 'Root' }, { id: 'c', label: 'Child' }] },
      },
    },
  },
  transcript: [{ speaker: 'SPEAKER_00', speakerName: 'Tester', text: 'Hello', start: 0 }],
};
fs.writeFileSync(out, JSON.stringify(p));
NODE
[ -s "$BODY1_FILE" ] || die "failed to write webhook body fixture"

mapfile -t HDR1 < <(sign_headers "$BODY1_FILE")
TS1="${HDR1[0]}"; SIG1="${HDR1[1]}"
[ -n "$TS1" ] && [ -n "$SIG1" ] || die "failed to generate webhook signature"
INVALID_SIG="$(printf '%064x' 0)"
mapfile -t HDR_BAD < <(sign_headers "$BODY1_FILE")
TS_BAD="${HDR_BAD[0]}"
CODE_BAD="$(curl -s -o /tmp/pocket-smoke-bad.json -w '%{http_code}' -X POST "$BASE/pocket/webhook" \
  -H 'content-type: application/json' \
  -H "X-HeyPocket-Timestamp: $TS_BAD" \
  -H "X-HeyPocket-Signature: $INVALID_SIG" \
  --data-binary @"$BODY1_FILE")"
[ "$CODE_BAD" = 401 ] || die "expected 401 for bad HMAC, got $CODE_BAD ($(cat /tmp/pocket-smoke-bad.json 2>/dev/null || true))"
log "PASS invalid HMAC rejected (401)"

mapfile -t HDR_OK < <(sign_headers "$BODY1_FILE")
TS_OK="${HDR_OK[0]}"; SIG_OK="${HDR_OK[1]}"
CODE_GOOD="$(curl -s -o /tmp/pocket-smoke-resp.json -w '%{http_code}' -X POST "$BASE/pocket/webhook" \
  -H 'content-type: application/json' \
  -H "X-HeyPocket-Timestamp: $TS_OK" \
  -H "X-HeyPocket-Signature: $SIG_OK" \
  --data-binary @"$BODY1_FILE")"
[ "$CODE_GOOD" = 200 ] || die "expected 200 for valid webhook, got $CODE_GOOD"
log "PASS valid signed webhook accepted (200)"

FOLDER_REL=""
for _ in $(seq 1 30); do
  if compgen -G "$POCKET_UPLOAD/Conversations/2026/03/2026-03-10/${TITLE}/summary.md" > /dev/null; then
    FOLDER_REL="Conversations/2026/03/2026-03-10/${TITLE}"
    break
  fi
  sleep 2
done
[ -n "$FOLDER_REL" ] || {
  compose logs pocket-uploader --tail 80 >&2 || true
  find "$POCKET_UPLOAD" -type f 2>/dev/null | head -20 >&2 || true
  die "uploaded files not found under Conversations/2026/03/2026-03-10/${TITLE}"
}

for f in summary.md transcript.md action-items.md mindmap.md; do
  [ -f "$POCKET_UPLOAD/$FOLDER_REL/$f" ] || die "missing $f"
done
log "PASS markdown files in expected folder"

EXTRA="$(find "$POCKET_UPLOAD/Conversations" -type f ! -name 'summary.md' ! -name 'transcript.md' ! -name 'action-items.md' ! -name 'mindmap.md' | head -1 || true)"
# only our four md files should exist in the recording folder
COUNT="$(find "$POCKET_UPLOAD/$FOLDER_REL" -maxdepth 1 -type f | wc -l)"
[ "$COUNT" -eq 4 ] || die "expected 4 files in folder, got $COUNT"
log "PASS only allowlisted .md files in folder"

OUT_FILE="$BODY2_FILE" ID="$POCKET_ID" AT="$RECORD_AT" node <<'NODE'
const fs = require('fs');
const { ID: id, AT: at, OUT_FILE: out } = process.env;
const p = {
  event: 'summary.regenerated',
  timestamp: '2026-03-10T17:00:00.000Z',
  recording: { id, title: 'Renamed Title', recordingAt: at },
  summarizations: { s1: { v2: { summary: { markdown: '## Updated\n\nRegenerated.' } } } },
};
fs.writeFileSync(out, JSON.stringify(p));
NODE
[ -s "$BODY2_FILE" ] || die "failed to write second webhook body fixture"
mapfile -t HDR2 < <(sign_headers "$BODY2_FILE")
TS2="${HDR2[0]}"; SIG2="${HDR2[1]}"
curl -sf -X POST "$BASE/pocket/webhook" \
  -H 'content-type: application/json' \
  -H "X-HeyPocket-Timestamp: $TS2" \
  -H "X-HeyPocket-Signature: $SIG2" \
  --data-binary @"$BODY2_FILE" >/dev/null

sleep 5
DUP_COUNT="$(find "$POCKET_UPLOAD/Conversations/2026/03/2026-03-10" -mindepth 1 -maxdepth 1 -type d | wc -l)"
[ "$DUP_COUNT" -eq 1 ] || die "expected one folder for pocket_id reuse, found $DUP_COUNT directories"
grep -q 'Regenerated' "$POCKET_UPLOAD/$FOLDER_REL/summary.md" || die "summary not updated in place"
log "PASS second event updates same folder (no duplicate)"

# Pocket secret must not work as Muse key
CODE_POCKET_ON_MUSE="$(curl -s -o /dev/null -w '%{http_code}' -X GET "$BASE/api/v1/signal" \
  -H "Authorization: Bearer $POCKET_SECRET")"
[ "$CODE_POCKET_ON_MUSE" = 401 ] || die "POCKET_WEBHOOK_SECRET must not auth Muse routes ($CODE_POCKET_ON_MUSE)"
log "PASS POCKET_WEBHOOK_SECRET rejected on /api/v1"

log "PASS pocket-webhook-smoke-test"
compose down -v