"""link obligations to customers and suppliers"""
from alembic import op
import sqlalchemy as sa

revision = "d2e3f4a5b6c7"
down_revision = "c1d2e3f4a5b6"
branch_labels = depends_on = None


def upgrade():
    # Existing rows get today's date: they have no recorded raised date.
    op.add_column("obligations", sa.Column("raised_on", sa.Date(), server_default=sa.func.current_date(), nullable=False))
    for col, table in (("customer_id", "customers"), ("supplier_id", "suppliers")):
        op.add_column("obligations", sa.Column(col, sa.Uuid()))
        op.create_foreign_key(f"fk_obligations_{col}", "obligations", table, [col], ["id"], ondelete="RESTRICT")
        op.create_index(f"ix_obligations_{col}", "obligations", [col])
    op.create_check_constraint(
        "ck_obligations_one_party", "obligations", "customer_id IS NULL OR supplier_id IS NULL")


def downgrade():
    op.drop_constraint("ck_obligations_one_party", "obligations")
    for col in ("customer_id", "supplier_id"):
        op.drop_column("obligations", col)
    op.drop_column("obligations", "raised_on")
