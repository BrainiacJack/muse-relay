# Deploy Muse Relay on Jeffrey's Hostinger VPS (Docker + Traefik)

Self-hosted stack: **relay** (Node HTTP server), **Postgres 16** (private volume), **backup sidecar** (encrypted `pg_dump` → Google Drive via rclone).

This fork removes Vercel and Neon. Production URL: **https://relay.brainiacjack.ai**

## Prerequisites

- Hostinger **KVM 2** VPS (Ubuntu 24.04) with Docker and Docker Compose v2.
- **Traefik** already terminating TLS on ports **80/443** (e.g. for n8n). This stack does **not** bind 80/443.
- DNS control for `brainiacjack.ai`.
- Local tools for first-time setup: `openssl`, `age`, `rclone` (only on the VPS for auth).

## 1. DNS

Create an **A** (or **AAAA**) record:

| Name | Value |
|------|--------|
| `relay` | Your VPS public IPv4 (or IPv6) |

Confirm: `dig +short relay.brainiacjack.ai` returns the VPS IP before expecting TLS.

## 2. Clone and configure env

```bash
git clone https://github.com/BrainiacJack/muse-relay.git
cd muse-relay
cp .env.example .env
chmod 600 .env
```

Generate strong values (never commit `.env`):

```bash
openssl rand -hex 32  # POSTGRES_PASSWORD
openssl rand -hex 32  # MUSE_KEY
openssl rand -hex 32  # GROK_KEY
openssl rand -hex 32  # WEBHOOK_SECRET
```

Set in `.env`:

- `POSTGRES_PASSWORD`, `MUSE_KEY`, `GROK_KEY`, `WEBHOOK_SECRET`
- `PUBLIC_BASE_URL=https://relay.brainiacjack.ai`
- `RELAY_HOST=relay.brainiacjack.ai`
- `TRAEFIK_NETWORK` — Docker network name Traefik uses (often `traefik` or `proxy`). Find with `docker network ls` on the VPS.

## 3. Traefik attachment

The `relay` service ships with labels for Traefik and joins the external network `TRAEFIK_NETWORK` (default `traefik`).

Ensure Traefik watches Docker (`providers.docker=true`) and has a certificate resolver matching `TRAEFIK_CERT_RESOLVER` (default `letsencrypt`).

**If Traefik is not on Docker:** publish relay on an internal port and add a file-based or manual router, e.g. forward `relay.brainiacjack.ai` → `http://127.0.0.1:3000` (not recommended on a shared VPS; prefer Docker network routing).

```yaml
# Example static config fragment (alternative)
http:
  routers:
    muse-relay:
      rule: Host(`relay.brainiacjack.ai`)
      entryPoints: [websecure]
      service: muse-relay
      tls:
        certResolver: letsencrypt
  services:
    muse-relay:
      loadBalancer:
        servers:
          - url: http://muse-relay-relay-1:3000
```

## 4. Backups — age + rclone → Google Drive

### 4.1 Age key (encryption)

On the VPS:

```bash
mkdir -p secrets/backup && chmod 700 secrets/backup
age-keygen -o secrets/backup/age.key
chmod 600 secrets/backup/age.key
age-keygen -y secrets/backup/age.key   # put this in .env as AGE_RECIPIENT=
```

Keep `age.key` off the repo and off Google Drive. Store a second copy somewhere safe (password manager / offline).

### 4.2 rclone (you authorize Google Drive)

On the VPS:

```bash
mkdir -p secrets/rclone && chmod 700 secrets/rclone
rclone config --config secrets/rclone/rclone.conf
```

Recommended layout:

1. **Remote `gdrive`** — type `drive`, your personal Google account.
2. **Crypt remote `gdrive-crypt`** — wraps `gdrive:` with a strong password (stored in rclone config, not in git).

Set in `.env`:

```bash
RCLONE_REMOTE=gdrive-crypt:muse-relay-backups
RCLONE_CONFIG_DIR=./secrets/rclone
AGE_KEY_FILE=./secrets/backup/age.key
```

The backup sidecar runs every **6 hours** (`BACKUP_INTERVAL_SECONDS=21600`), keeps **14 days** locally and on Drive, and stores `*.dump.age` + `.sha256` sidecars.

## 5. Start production

```bash
docker compose pull   # when using pinned postgres image
docker compose build
docker compose up -d
docker compose ps
curl -fsS https://relay.brainiacjack.ai/health
```

Expect `{"status":"ok","database":"up"}`.

**Memory limits (Compose):** relay 512M, Postgres 1G, backup 256M — tuned for 8GB RAM alongside n8n.

## 6. Grok Bot + Muse

Same as upstream README: MCP connector pointed at `https://relay.brainiacjack.ai/mcp`, Muse REST at `/api/v1/*` with `MUSE_KEY`. Configure `GROK_WEBHOOK_URL` / `GROK_WEBHOOK_AUTH` in `.env` and restart relay (no redeploy platform).

## 7. Backup verify and restore

**Manual backup run:**

```bash
docker compose exec backup /usr/local/bin/run-backup.sh
docker compose exec backup ls -lt /backups | head
```

**Restore into a new database** (for drills; does not replace live `muse_relay` until you switch `DATABASE_URL`):

```bash
# Copy dump into the backup volume if needed, or run from /backups inside container
docker compose exec backup /usr/local/bin/restore.sh /backups/20260101T120000Z.dump.age muse_relay_restore
docker compose exec postgres psql -U muse -d muse_relay_restore -c 'SELECT count(*) FROM threads;'
```

To **replace** production data: stop relay, restore over `muse_relay` (script drops/recreates DB), start relay.

**Automated smoke test (local/CI):**

```bash
./scripts/docker-smoke-test.sh
```

Uses `docker-compose.smoke.yml` (host networking workaround where needed; production uses `postgres:5432` on the Compose network).

## 8. Upgrades

```bash
git pull
docker compose build relay backup
docker compose up -d
```

Postgres major upgrades are manual (dump/restore to a new major image). Take a backup first.

## 9. Security operations

- Rotate `MUSE_KEY` / `GROK_KEY` in `.env` and `docker compose up -d`.
- Prefer HMAC webhook verification (`X-Relay-Signature`); avoid `WEBHOOK_SEND_PLAINTEXT_SECRET=true` unless required.
- Postgres has **no** published ports in production compose.
- Review dependency advisories: `npm audit` in the relay image build context.

## Troubleshooting

| Symptom | Check |
|---------|--------|
| 502 from Traefik | `docker compose logs relay`, network `TRAEFIK_NETWORK`, labels |
| `database: down` on `/health` | `docker compose logs postgres`, `DATABASE_URL` password encoding |
| Backups not on Drive | `docker compose logs backup`, `rclone ls gdrive-crypt:muse-relay-backups --config secrets/rclone/rclone.conf` |
| Muse timeouts on `/ask` | Long polls up to ~280s; ensure Traefik idle timeout is not shorter than 300s |