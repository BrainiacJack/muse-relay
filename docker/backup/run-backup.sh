#!/usr/bin/env bash
# pg_dump → age encrypt → local store → optional rclone upload → prune (14d local + remote).
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BASE="${BACKUP_DIR}/${STAMP}"
mkdir -p "$BACKUP_DIR"

echo "[backup] dumping database ${PGDATABASE}@${PGHOST}..."
pg_dump -h "$PGHOST" -p "${PGPORT:-5432}" -U "$PGUSER" -d "$PGDATABASE" -F c -f "${BASE}.dump"

encrypt_age() {
  local infile="$1" outfile="$2"
  if [[ -n "${AGE_RECIPIENT:-}" ]]; then
    age -r "$AGE_RECIPIENT" -o "$outfile" "$infile"
    return
  fi
  if [[ -f /secrets/age.key ]]; then
    pub="$(age-keygen -y /secrets/age.key)"
    age -r "$pub" -o "$outfile" "$infile"
    return
  fi
  echo "[backup] ERROR: set AGE_RECIPIENT or mount age identity at /secrets/age.key" >&2
  exit 1
}

encrypt_age "${BASE}.dump" "${BASE}.dump.age"
rm -f "${BASE}.dump"
sha256sum "${BASE}.dump.age" > "${BASE}.dump.age.sha256"
echo "[backup] wrote ${BASE}.dump.age"

if [[ "${RCLONE_SKIP_UPLOAD:-false}" == "true" ]]; then
  echo "[backup] RCLONE_SKIP_UPLOAD=true — skipping remote upload"
else
  if [[ ! -f "${RCLONE_CONFIG:-/config/rclone/rclone.conf}" ]]; then
    echo "[backup] ERROR: rclone config missing at ${RCLONE_CONFIG}" >&2
    exit 1
  fi
  remote="${RCLONE_REMOTE:?set RCLONE_REMOTE}"
  echo "[backup] uploading to ${remote}..."
  rclone copy "${BASE}.dump.age" "${remote}/" --config "$RCLONE_CONFIG"
  rclone copy "${BASE}.dump.age.sha256" "${remote}/" --config "$RCLONE_CONFIG"
fi

echo "[backup] pruning local files older than ${RETENTION_DAYS} days..."
find "$BACKUP_DIR" -maxdepth 1 -type f -name '*.dump.age' -mtime "+${RETENTION_DAYS}" -print -delete
find "$BACKUP_DIR" -maxdepth 1 -type f -name '*.sha256' -mtime "+${RETENTION_DAYS}" -print -delete

if [[ "${RCLONE_SKIP_UPLOAD:-false}" != "true" && -n "${RCLONE_REMOTE:-}" ]]; then
  echo "[backup] pruning remote files older than ${RETENTION_DAYS} days..."
  rclone delete "${RCLONE_REMOTE}" --min-age "${RETENTION_DAYS}d" --include '*.dump.age' --include '*.sha256' --config "$RCLONE_CONFIG" || true
fi