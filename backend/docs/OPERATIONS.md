# BizFlow Operations & Recovery Guide

## 1. PostgreSQL Backup & Restore
- **Create Backup:** Run `.\backend\scripts\backup_db.ps1` (outputs timestamped `.sql` to `backend/backups/`).
- **Encrypted External Backup:** Encrypt `backend/backups/*.sql` with 7-Zip AES-256 or GPG before copying to external drive/cloud.
- **Restore:** `Get-Content <backup.sql> | docker exec -i bizflow-db psql -U bizflow_app -d bizflow`

## 2. Cloudflare Tunnel & HTTPS Production Readiness
- PostgreSQL is bound strictly to `127.0.0.1:5433` (never exposed publicly).
- Configure `cloudflared` tunnel to route `https://api.<domain>` -> `http://127.0.0.1:8000` and `https://<domain>` -> `http://127.0.0.1:3000`.
- In `backend/.env` for HTTPS deployment, set:
  - `SESSION_COOKIE_SECURE=True`
  - `FRONTEND_URL=https://<domain>`
  - `BACKEND_URL=https://api.<domain>`
  - `GOOGLE_REDIRECT_URI=https://api.<domain>/auth/google/callback`

## 3. Google Calendar Integration Setup
- Add `https://www.googleapis.com/auth/calendar.events` to Google OAuth consent screen and store refresh tokens server-side in `backend/.env` when ready.
