
"""finance brokerage obligations and amount audit trail

Revision ID: f4a5b6c7d8e9
Revises: cb9ce8ab4d34
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f4a5b6c7d8e9"
down_revision: Union[str, Sequence[str], None] = "cb9ce8ab4d34"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Reuse the existing brokerage_deals table.
    # It is created by ce74b7c965fa and extended by cb9ce8ab4d34.

    op.create_table(
        "amount_changes",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("obligation_id", sa.Uuid(), nullable=False),
        sa.Column("old_amount", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column("new_amount", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column("reason", sa.String(length=255), nullable=True),
        sa.Column(
            "changed_at",
            sa.DateTime(),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["obligation_id"],
            ["obligations.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_index(
        op.f("ix_amount_changes_obligation_id"),
        "amount_changes",
        ["obligation_id"],
        unique=False,
    )

    op.add_column(
        "obligations",
        sa.Column("deal_id", sa.Uuid(), nullable=True),
    )
    op.add_column(
        "obligations",
        sa.Column("leg", sa.String(length=6), nullable=True),
    )
    op.add_column(
        "obligations",
        sa.Column("route", sa.String(length=24), nullable=True),
    )
    op.add_column(
        "obligations",
        sa.Column("cancelled_at", sa.DateTime(), nullable=True),
    )

    op.create_index(
        op.f("ix_obligations_deal_id"),
        "obligations",
        ["deal_id"],
        unique=False,
    )

    op.create_unique_constraint(
        "uq_obligations_deal_leg",
        "obligations",
        ["deal_id", "leg"],
    )

    op.create_foreign_key(
        "fk_obligations_deal",
        "obligations",
        "brokerage_deals",
        ["deal_id"],
        ["id"],
        ondelete="RESTRICT",
    )

    op.create_check_constraint(
        "ck_obligations_leg",
        "obligations",
        "leg IS NULL OR leg IN ('buyer', 'seller')",
    )

    op.create_check_constraint(
        "ck_obligations_route",
        "obligations",
        "route IS NULL OR route IN "
        "('customer_to_owner', 'customer_to_supplier', "
        "'supplier_to_owner', 'supplier_to_customer')",
    )

    op.create_check_constraint(
        "ck_obligations_deal_leg",
        "obligations",
        "(deal_id IS NULL) = (leg IS NULL)",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_obligations_deal_leg", "obligations", type_="check"
    )
    op.drop_constraint(
        "ck_obligations_route", "obligations", type_="check"
    )
    op.drop_constraint(
        "ck_obligations_leg", "obligations", type_="check"
    )
    op.drop_constraint(
        "fk_obligations_deal", "obligations", type_="foreignkey"
    )
    op.drop_constraint(
        "uq_obligations_deal_leg", "obligations", type_="unique"
    )

    op.drop_index(
        op.f("ix_obligations_deal_id"),
        table_name="obligations",
    )

    op.drop_column("obligations", "cancelled_at")
    op.drop_column("obligations", "route")
    op.drop_column("obligations", "leg")
    op.drop_column("obligations", "deal_id")

    op.drop_index(
        op.f("ix_amount_changes_obligation_id"),
        table_name="amount_changes",
    )
    op.drop_table("amount_changes")
