#!/usr/bin/env bash
set -euo pipefail

interval="${BACKUP_INTERVAL_SECONDS:-21600}"
echo "[backup] starting loop; interval=${interval}s retention=${BACKUP_RETENTION_DAYS:-14}d"

while true; do
  if /usr/local/bin/run-backup.sh; then
    echo "[backup] run completed"
  else
    echo "[backup] run failed (will retry at next interval)" >&2
  fi
  sleep "$interval"
done