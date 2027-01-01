from alembic import op
import sqlalchemy as sa

revision = "0004_encrypted_tenant_credentials"
down_revision = "0003_invitations_and_admin"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "tenant_database_configs",
        sa.Column("encrypted_connection_url", sa.Text(), nullable=True),
    )


def downgrade():
    op.drop_column(
        "tenant_database_configs",
        "encrypted_connection_url",
    )
