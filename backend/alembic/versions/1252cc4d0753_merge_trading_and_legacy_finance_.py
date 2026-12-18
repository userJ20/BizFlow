"""merge trading and legacy finance migrations

Revision ID: 1252cc4d0753
Revises: 912b43aed026, b7c8d9e0f1a2
Create Date: 2026-12-18 17:48:40.290645

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '1252cc4d0753'
down_revision: Union[str, Sequence[str], None] = ('912b43aed026', 'b7c8d9e0f1a2')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass
