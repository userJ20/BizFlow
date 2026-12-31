# BizFlow SaaS Deployment, Migration & Backup Guide

## 1. Architecture Overview
- **Frontend**: Next.js 16.5.1 (App Router, Turbopack), PWA with offline queue.
- **Backend**: FastAPI + Authlib Google OAuth 2.0 + SQLAlchemy.
- **Databases**:
  - Central Platform DB (`PLATFORM_DATABASE_URL`) managed via `platform_alembic.ini` (`0003_invitations_and_admin`).
  - Per-Tenant Business DBs managed via `alembic.ini` (head `f2a7b9c1d4e6`).

## 2. Database Migrations
Run platform migrations:
```bash
cd backend
alembic -c platform_alembic.ini upgrade head
```
Run business schema migrations:
```bash
cd backend
alembic -c alembic.ini upgrade head
```

## 3. Production Environment Variables
Copy `.env.example` to `.env` and set:
- `PLATFORM_ADMIN_EMAILS`: Comma-separated list of authorized platform administrator Google emails.
- `EMAIL_PROVIDER=smtp` and `SMTP_*` credentials for invitation delivery.
- `SESSION_COOKIE_SECURE=true` and `HTTPS` callback URLs behind your reverse proxy (Nginx/Caddy).

## 4. Backup & Restoration
- Back up the platform database and each tenant database with `pg_dump -Fc`.
- Back up `backend/storage/` for uploaded documents.
- Restore with `pg_restore -d <target_db> <dump_file>`.
