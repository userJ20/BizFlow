# BizFlow Automated Backup & Disaster Recovery Guide

## 1. Architecture
- **Dedicated Backup Container**: Runs `backend/Dockerfile.backup` (`backup` service in `docker-compose.prod.yml`) with read-only access to `document_storage`, internal network access to `postgres`, and encrypted off-server upload via **Restic** to any S3-compatible provider (Cloudflare R2, Backblaze B2, AWS S3).
- **Dynamic Tenant Discovery**: Enumerates all registered tenants (including `active` and `suspended`) from `platform_tenants` and `tenant_database_configs`.
- **Database Backups**: Uses `pg_dump -Fc` and verifies every archive with `pg_restore --list`.
- **Document Backups**: Copies `backend/storage/` with a SHA-256 manifest and detects mid-copy modifications.

## 2. Schedule & Retention
- **Daily Schedule**: 02:00 IST (20:30 UTC) via `scripts/backup_cli.py schedule`.
- **Retention Defaults**: 7 daily, 4 weekly, 12 monthly snapshots (`BACKUP_RETENTION_DAILY`, `BACKUP_RETENTION_WEEKLY`, `BACKUP_RETENTION_MONTHLY`), pruned only after `restic check` succeeds.
- **Recovery Objectives**: RPO target of 24 hours; RTO target of 4–8 hours (operational targets, not guarantees).

## 3. Manual Commands
```bash
# Run a complete backup
docker compose -f docker-compose.prod.yml run --rm backup python scripts/backup_cli.py backup

# Check backup status
docker compose -f docker-compose.prod.yml run --rm backup python scripts/backup_cli.py status

# Verify backup repository
docker compose -f docker-compose.prod.yml run --rm backup python scripts/backup_cli.py verify

# List available snapshots
docker compose -f docker-compose.prod.yml run --rm backup python scripts/backup_cli.py snapshots
```

## 4. Disaster Recovery (Full VPS Loss & Individual Tenant)
1. Provision replacement VPS, install Docker, clone repo, and configure `.env` + `Caddyfile`.
2. Initialize Restic access and restore snapshot: `restic restore latest --target /tmp/restore`.
3. Restore platform DB and tenant DBs with explicit confirmation:
   ```bash
   python scripts/backup_cli.py restore-db --dump /tmp/restore/.../platform.dump --target-url "$PLATFORM_DATABASE_URL" --confirm
   ```
4. Restore `document_storage` volume and start services with `docker compose -f docker-compose.prod.yml up -d`.
