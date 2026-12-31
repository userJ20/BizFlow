import argparse
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from app.core.config import settings
from app.platform.backup import (
    BackupConfig,
    execute_full_backup,
    restore_postgres_database,
    run_restic_command,
)
from app.platform.session import get_platform_session_factory


def _build_config() -> BackupConfig:
    return BackupConfig(
        platform_db_url=settings.platform_database_url or "",
        storage_dir=Path(os.getenv("BIZFLOW_STORAGE_DIR", "/app/storage")),
        state_dir=Path(os.getenv("BIZFLOW_BACKUP_STATE_DIR", "/app/backup_state")),
        restic_repository=os.getenv("RESTIC_REPOSITORY"),
        restic_password=os.getenv("RESTIC_PASSWORD"),
        retention_daily=int(os.getenv("BACKUP_RETENTION_DAILY", "7")),
        retention_weekly=int(os.getenv("BACKUP_RETENTION_WEEKLY", "4")),
        retention_monthly=int(os.getenv("BACKUP_RETENTION_MONTHLY", "12")),
        alert_email=os.getenv("BACKUP_ALERT_EMAIL"),
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="BizFlow Backup & Disaster Recovery CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("backup", help="Run a full platform, tenant, and document backup")
    sub.add_parser("status", help="Show last backup status")
    sub.add_parser("verify", help="Verify Restic repository integrity")
    sub.add_parser("snapshots", help="List available Restic snapshots")
    sub.add_parser("schedule", help="Run daily scheduled backups at 02:00 IST (20:30 UTC)")

    restore_cmd = sub.add_parser("restore-db", help="Restore a PostgreSQL dump archive")
    restore_cmd.add_argument("--dump", required=True, help="Path to .dump archive")
    restore_cmd.add_argument("--target-url", required=True, help="Target PostgreSQL URL")
    restore_cmd.add_argument("--confirm", action="store_true", help="Confirm destructive overwrite")

    args = parser.parse_args()
    cfg = _build_config()

    if args.command == "backup":
        factory = get_platform_session_factory(cfg.platform_db_url)
        with factory() as db:
            res = execute_full_backup(db, cfg)
        print(json.dumps(res.__dict__, indent=2))
        return 0 if res.success else 1

    if args.command == "status":
        status_file = cfg.state_dir / "backup_status.json"
        if not status_file.exists():
            print(json.dumps({"status": "no_backups_recorded"}))
            return 0
        print(status_file.read_text(encoding="utf-8"))
        return 0

    if args.command == "verify":
        res = run_restic_command(["check"], cfg)
        print(res.stdout)
        return 0

    if args.command == "snapshots":
        res = run_restic_command(["snapshots"], cfg)
        print(res.stdout)
        return 0

    if args.command == "restore-db":
        restore_postgres_database(Path(args.dump), args.target_url, confirm=args.confirm)
        print("Database restore completed.")
        return 0

    if args.command == "schedule":
        # 02:00 IST == 20:30 UTC
        last_run_date = None
        while True:
            now = datetime.now(timezone.utc)
            if now.hour == 20 and now.minute == 30 and last_run_date != now.date():
                last_run_date = now.date()
                factory = get_platform_session_factory(cfg.platform_db_url)
                with factory() as db:
                    execute_full_backup(db, cfg)
            time.sleep(30)

    return 0


if __name__ == "__main__":
    sys.exit(main())
