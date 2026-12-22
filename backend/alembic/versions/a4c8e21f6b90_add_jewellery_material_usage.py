"""add jewellery costing mode and material usage

Revision ID: a4c8e21f6b90
Revises: 9329f1ddbc8f
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a4c8e21f6b90"
down_revision: Union[str, Sequence[str], None] = "9329f1ddbc8f"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "jewellery_products",
        sa.Column("costing_mode", sa.String(20), nullable=False, server_default="manual"),
    )
    op.alter_column("jewellery_products", "costing_mode", server_default=None)

    op.create_table(
        "jewellery_product_materials",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.Column("purchase_id", sa.Uuid(), nullable=False),
        sa.Column("material_type", sa.String(20), nullable=False),
        sa.Column("quantity_used", sa.Numeric(12, 3), nullable=False),
        sa.Column("rate_snapshot", sa.Numeric(14, 2), nullable=False),
        sa.Column("calculated_cost", sa.Numeric(14, 2), nullable=False),
        sa.ForeignKeyConstraint(["owner_id"], ["owners.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["product_id"], ["jewellery_products.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["purchase_id"], ["jewellery_purchases.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_index("ix_jewellery_product_materials_owner_id", "jewellery_product_materials", ["owner_id"])
    op.create_index("ix_jewellery_product_materials_product_id", "jewellery_product_materials", ["product_id"])
    op.create_index("ix_jewellery_product_materials_purchase_id", "jewellery_product_materials", ["purchase_id"])


def downgrade() -> None:
    op.drop_index("ix_jewellery_product_materials_purchase_id", table_name="jewellery_product_materials")
    op.drop_index("ix_jewellery_product_materials_product_id", table_name="jewellery_product_materials")
    op.drop_index("ix_jewellery_product_materials_owner_id", table_name="jewellery_product_materials")
    op.drop_table("jewellery_product_materials")
    op.drop_column("jewellery_products", "costing_mode")
