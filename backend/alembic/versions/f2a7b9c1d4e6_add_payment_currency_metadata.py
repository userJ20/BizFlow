"""add per-payment currency metadata"""

from alembic import op
import sqlalchemy as sa

revision = "f2a7b9c1d4e6"
down_revision = "e11f3c629ef8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("payments", sa.Column("currency", sa.String(length=3), server_default="INR", nullable=False))
    op.add_column("payments", sa.Column("exchange_rate", sa.Numeric(14, 4), nullable=True))
    op.add_column("payments", sa.Column("foreign_amount", sa.Numeric(14, 2), nullable=True))


def downgrade() -> None:
    op.drop_column("payments", "foreign_amount")
    op.drop_column("payments", "exchange_rate")
    op.drop_column("payments", "currency")
