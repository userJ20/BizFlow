"""finance tables"""
from alembic import op
from app.db.base import Base
from app.modules.finance import models as m

revision = "a1f2c3d4e5f6"
down_revision = "16df8e97f7c8"
branch_labels = depends_on = None
TABLES = [x.__table__ for x in (m.Account, m.Obligation, m.DueDateChange, m.Payment)]

def upgrade():
    Base.metadata.create_all(op.get_bind(), tables=TABLES)

def downgrade():
    Base.metadata.drop_all(op.get_bind(), tables=TABLES)
