
"""add settings and audit tables

Revision ID: 84fe94897318
Revises: b2696070b8e0
Create Date: 2026-12-23 14:13:15.628558
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# Revision identifiers.
revision: str = "84fe94897318"
down_revision: Union[str, Sequence[str], None] = "b2696070b8e0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create Settings tables and protect audit records."""

    op.create_table(
        "owner_settings",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("app_password_hash", sa.String(length=255), nullable=True),
        sa.Column(
            "app_password_enabled",
            sa.Boolean(),
            server_default="false",
            nullable=False,
        ),
        sa.Column(
            "auto_lock_minutes",
            sa.Integer(),
            server_default="5",
            nullable=False,
        ),
        sa.Column(
            "failed_attempts",
            sa.Integer(),
            server_default="0",
            nullable=False,
        ),
        sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["owners.id"],
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_index(
        op.f("ix_owner_settings_owner_id"),
        "owner_settings",
        ["owner_id"],
        unique=True,
    )

    op.create_table(
        "settings_audit_logs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("action", sa.String(length=100), nullable=False),
        sa.Column("category", sa.String(length=50), nullable=False),
        sa.Column("outcome", sa.String(length=30), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column("resource_id", sa.String(length=255), nullable=True),
        sa.Column("previous_hash", sa.String(length=64), nullable=False),
        sa.Column("event_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["owners.id"],
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("event_hash"),
    )

    op.create_index(
        op.f("ix_settings_audit_logs_action"),
        "settings_audit_logs",
        ["action"],
        unique=False,
    )

    op.create_index(
        op.f("ix_settings_audit_logs_created_at"),
        "settings_audit_logs",
        ["created_at"],
        unique=False,
    )

    op.create_index(
        op.f("ix_settings_audit_logs_owner_id"),
        "settings_audit_logs",
        ["owner_id"],
        unique=False,
    )

    # Reject UPDATE and DELETE operations on audit records.
    op.execute("""
        CREATE OR REPLACE FUNCTION prevent_settings_audit_mutation()
        RETURNS TRIGGER AS $$
        BEGIN
            RAISE EXCEPTION
                'Settings audit logs are immutable. Operation % is prohibited.',
                TG_OP;
        END;
        $$ LANGUAGE plpgsql;
    """)

    op.execute("""
        CREATE TRIGGER trg_settings_audit_no_update_delete
        BEFORE UPDATE OR DELETE ON settings_audit_logs
        FOR EACH ROW
        EXECUTE FUNCTION prevent_settings_audit_mutation();
    """)

    # Reject TRUNCATE operations on audit records.
    op.execute("""
        CREATE TRIGGER trg_settings_audit_no_truncate
        BEFORE TRUNCATE ON settings_audit_logs
        FOR EACH STATEMENT
        EXECUTE FUNCTION prevent_settings_audit_mutation();
    """)


def downgrade() -> None:
    """Remove Settings tables and their protection triggers."""

    op.execute("""
        DROP TRIGGER IF EXISTS trg_settings_audit_no_truncate
        ON settings_audit_logs;
    """)

    op.execute("""
        DROP TRIGGER IF EXISTS trg_settings_audit_no_update_delete
        ON settings_audit_logs;
    """)

    op.execute("""
        DROP FUNCTION IF EXISTS prevent_settings_audit_mutation();
    """)

    op.drop_index(
        op.f("ix_settings_audit_logs_owner_id"),
        table_name="settings_audit_logs",
    )

    op.drop_index(
        op.f("ix_settings_audit_logs_created_at"),
        table_name="settings_audit_logs",
    )

    op.drop_index(
        op.f("ix_settings_audit_logs_action"),
        table_name="settings_audit_logs",
    )

    op.drop_table("settings_audit_logs")

    op.drop_index(
        op.f("ix_owner_settings_owner_id"),
        table_name="owner_settings",
    )

    op.drop_table("owner_settings")
