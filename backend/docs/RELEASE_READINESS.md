# BizFlow Release Readiness

## Target architecture

The VPS is the source of truth: PostgreSQL is private to the VPS, FastAPI is served behind HTTPS, and Next.js is served through the same domain or an approved frontend host. Office and mobile clients use the HTTPS API; IndexedDB is only a temporary mutation queue.

## Required production configuration

Set these through the VPS secret manager or protected environment file; never commit them:

- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`
- `POSTGRES_HOST` and `POSTGRES_PORT` for the private VPS network
- `FRONTEND_URL=https://<frontend-domain>`
- `BACKEND_URL=https://<api-domain>`
- `GOOGLE_REDIRECT_URI=https://<api-domain>/auth/google/callback`
- `SESSION_SECRET` to a newly generated secret
- `SESSION_COOKIE_SECURE=True`
- `OWNER_EMAIL` to the registered owner account

PostgreSQL must not publish a public host port. Permit only the backend's private network or localhost. Permit TCP 443 to the reverse proxy; expose port 8000 only on the private interface if a proxy requires it.

## Service checks

Before release, verify:

1. `GET /health` returns HTTP 200.
2. `GET /health/db` returns HTTP 200 against the intended PostgreSQL instance.
3. OAuth callback redirects to the HTTPS frontend.
4. Session cookies are Secure and HttpOnly in the deployed browser.
5. A non-owner account cannot read any protected endpoint.
6. `alembic heads` has one head and the live `alembic_version` is inspected before migration.

## Backup and recovery

`backend/scripts/backup_db.ps1` creates a timestamped logical dump. Production operation must additionally:

- encrypt the dump before copying it off-host;
- retain encrypted backups according to the chosen retention policy;
- back up `backend/storage` or the configured document volume separately;
- restore both into an isolated PostgreSQL/database and storage directory;
- run `/health/db` and representative read-only API checks against the isolated restore.

A successful `pg_dump` is not a recovery test. Do not restore over production during verification.

## Current verification boundary

Local tests and builds are runnable. Live PostgreSQL, HTTPS, OAuth, VPS restart recovery, device synchronization, and isolated restore require the actual deployment environment and credentials; they must be recorded as blocked until performed.
