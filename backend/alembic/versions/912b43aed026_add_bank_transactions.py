
"""add bank transactions

Revision ID: 912b43aed026
Revises: 28341c98e4d9
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "912b43aed026"
down_revision: Union[str, Sequence[str], None] = "28341c98e4d9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "bank_transactions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=30), nullable=False),
        sa.Column("amount", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column("transaction_date", sa.Date(), nullable=False),
        sa.Column("description", sa.String(length=255), nullable=False),
        sa.Column("party", sa.String(length=255), nullable=False),
        sa.Column("reference", sa.String(length=100), nullable=False),
        sa.Column("notes", sa.String(length=500), nullable=False),
        sa.Column("transfer_id", sa.Uuid(), nullable=True),
        sa.Column("linked_account_id", sa.Uuid(), nullable=True),
        sa.CheckConstraint(
            "amount > 0",
            name="ck_bank_transactions_amount_positive",
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["owners.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["account_id", "owner_id"],
            ["accounts.id", "accounts.owner_id"],
            name="fk_bank_transactions_account_owner",
        ),
        sa.ForeignKeyConstraint(
            ["linked_account_id", "owner_id"],
            ["accounts.id", "accounts.owner_id"],
            name="fk_bank_transactions_linked_account_owner",
        ),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_index(
        op.f("ix_bank_transactions_owner_id"),
        "bank_transactions",
        ["owner_id"],
        unique=False,
    )

    op.create_index(
        op.f("ix_bank_transactions_transfer_id"),
        "bank_transactions",
        ["transfer_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        op.f("ix_bank_transactions_transfer_id"),
        table_name="bank_transactions",
    )
    op.drop_index(
        op.f("ix_bank_transactions_owner_id"),
        table_name="bank_transactions",
    )
    op.drop_table("bank_transactions")
