"""separate finance brokerage deals

Revision ID: 1ef16d5c2d3d
Revises: f4a5b6c7d8e9
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "1ef16d5c2d3d"
down_revision: Union[str, Sequence[str], None] = "f4a5b6c7d8e9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "finance_brokerage_deals",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("reference", sa.String(50), nullable=False),
        sa.Column("deal_date", sa.Date(), nullable=False),
        sa.Column("buyer_name", sa.String(255), nullable=False),
        sa.Column("seller_name", sa.String(255), nullable=False),
        sa.Column("buyer_customer_id", sa.Uuid(), nullable=True),
        sa.Column("seller_supplier_id", sa.Uuid(), nullable=True),
        sa.Column("quality", sa.String(100), nullable=True),
        sa.Column("sieve", sa.String(100), nullable=True),
        sa.Column("pieces", sa.Integer(), nullable=True),
        sa.Column("carats", sa.Numeric(12, 3), nullable=True),
        sa.Column("rate", sa.Numeric(14, 2), nullable=True),
        sa.Column("deal_value", sa.Numeric(14, 2), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "status",
            sa.String(20),
            server_default="active",
            nullable=False,
        ),
        sa.Column("cancelled_at", sa.DateTime(), nullable=True),
        sa.Column("cancel_reason", sa.String(255), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["owners.id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["buyer_customer_id"], ["customers.id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["seller_supplier_id"], ["suppliers.id"], ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "owner_id", "reference",
            name="uq_finance_brokerage_owner_reference",
        ),
        sa.CheckConstraint(
            "status IN ('active', 'cancelled')",
            name="ck_finance_brokerage_status",
        ),
        sa.CheckConstraint(
            "deal_value > 0",
            name="ck_finance_brokerage_deal_value",
        ),
    )

    op.create_index(
        "ix_finance_brokerage_deals_owner_id",
        "finance_brokerage_deals",
        ["owner_id"],
    )

    op.create_index(
        "ix_finance_brokerage_deals_deal_date",
        "finance_brokerage_deals",
        ["deal_date"],
    )

    # No existing obligations reference the old table.
    op.drop_constraint(
        "fk_obligations_deal",
        "obligations",
        type_="foreignkey",
    )

    op.create_foreign_key(
        "fk_obligations_deal",
        "obligations",
        "finance_brokerage_deals",
        ["deal_id"],
        ["id"],
        ondelete="RESTRICT",
    )


def downgrade() -> None:
    op.drop_constraint(
        "fk_obligations_deal",
        "obligations",
        type_="foreignkey",
    )

    op.create_foreign_key(
        "fk_obligations_deal",
        "obligations",
        "brokerage_deals",
        ["deal_id"],
        ["id"],
        ondelete="RESTRICT",
    )

    op.drop_index(
        "ix_finance_brokerage_deals_deal_date",
        table_name="finance_brokerage_deals",
    )
    op.drop_index(
        "ix_finance_brokerage_deals_owner_id",
        table_name="finance_brokerage_deals",
    )
    op.drop_table("finance_brokerage_deals")
