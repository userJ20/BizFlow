
"""link trading and jewellery finance obligations

Revision ID: 5faab913df88
Revises: 3f44314b8291
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "5faab913df88"
down_revision: Union[str, Sequence[str], None] = "3f44314b8291"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


LINKS = [
    (
        "trading_stock_batches",
        "fk_trading_stock_batches_finance_owner",
        "uq_trading_stock_batches_finance_obligation",
    ),
    (
        "trading_stock_sales",
        "fk_trading_stock_sales_finance_owner",
        "uq_trading_stock_sales_finance_obligation",
    ),
    (
        "jewellery_purchases",
        "fk_jewellery_purchases_finance_owner",
        "uq_jewellery_purchases_finance_obligation",
    ),
    (
        "jewellery_sales",
        "fk_jewellery_sales_finance_owner",
        "uq_jewellery_sales_finance_obligation",
    ),
]


def upgrade() -> None:
    for table, fk_name, unique_name in LINKS:
        op.add_column(
            table,
            sa.Column("finance_obligation_id", sa.Uuid(), nullable=True),
        )

        op.create_foreign_key(
            fk_name,
            table,
            "obligations",
            ["finance_obligation_id", "owner_id"],
            ["id", "owner_id"],
        )

        op.create_unique_constraint(
            unique_name,
            table,
            ["finance_obligation_id"],
        )


def downgrade() -> None:
    for table, fk_name, unique_name in reversed(LINKS):
        op.drop_constraint(unique_name, table, type_="unique")
        op.drop_constraint(fk_name, table, type_="foreignkey")
        op.drop_column(table, "finance_obligation_id")
