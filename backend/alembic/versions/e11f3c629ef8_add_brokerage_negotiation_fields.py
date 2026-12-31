"""add brokerage negotiation fields"""

from alembic import op
import sqlalchemy as sa

revision = "e11f3c629ef8"
down_revision = "1ef16d5c2d3d"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Compatibility tail: these columns were introduced by cb9ce8ab4d34.
    pass


def downgrade() -> None:
    pass
