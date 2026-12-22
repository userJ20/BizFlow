"""merge jewellery costing with finance and trading migrations

Revision ID: b2696070b8e0
Revises: 1cb029f9b34b, a4c8e21f6b90
Create Date: 2026-12-22 15:13:35.332132

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b2696070b8e0'
down_revision: Union[str, Sequence[str], None] = ('1cb029f9b34b', 'a4c8e21f6b90')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass
