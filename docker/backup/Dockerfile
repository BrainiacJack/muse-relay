FROM debian:bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl gnupg \
    && install -d /usr/share/postgresql-common/pgdg \
    && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc | gpg --dearmor -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.gpg \
    && echo 'deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.gpg] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main' > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
      postgresql-client-16 age rclone bash coreutils findutils \
    && rm -rf /var/lib/apt/lists/*

COPY run-backup.sh restore.sh entrypoint.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/run-backup.sh /usr/local/bin/restore.sh /usr/local/bin/entrypoint.sh

ENV BACKUP_DIR=/backups \
    BACKUP_INTERVAL_SECONDS=21600 \
    BACKUP_RETENTION_DAYS=14

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]