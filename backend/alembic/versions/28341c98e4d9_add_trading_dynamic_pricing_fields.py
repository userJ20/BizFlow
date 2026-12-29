
"""add trading dynamic pricing fields

Revision ID: 28341c98e4d9
Revises: b0e0b4b043d7
Create Date: 2026-12-16 00:26:41.354582
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "28341c98e4d9"
down_revision: Union[str, Sequence[str], None] = "b0e0b4b043d7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "trading_stock_batches",
        sa.Column("purchase_rate", sa.Numeric(14, 2), nullable=True),
    )
    op.add_column(
        "trading_stock_batches",
        sa.Column(
            "desired_additional_profit_per_carat",
            sa.Numeric(14, 2),
            nullable=True,
        ),
    )
    op.add_column(
        "trading_stock_sales",
        sa.Column("selling_rate", sa.Numeric(14, 2), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("trading_stock_sales", "selling_rate")
    op.drop_column(
        "trading_stock_batches",
        "desired_additional_profit_per_carat",
    )
    op.drop_column("trading_stock_batches", "purchase_rate")
