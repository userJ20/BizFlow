"""merge trading and finance ledger migrations

Revision ID: 1cb029f9b34b
Revises: 1252cc4d0753, d2e3f4a5b6c7
Create Date: 2026-12-18 18:24:06.598445

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '1cb029f9b34b'
down_revision: Union[str, Sequence[str], None] = ('1252cc4d0753', 'd2e3f4a5b6c7')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass
