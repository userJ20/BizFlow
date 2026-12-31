"""Track tenant provisioning and business schema lifecycle state."""

from alembic import op
import sqlalchemy as sa

revision = "0002_tenant_lifecycle"
down_revision = "0001_platform_registry"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("platform_tenants", sa.Column("provisioning_error", sa.String(500), nullable=True))
    op.add_column("platform_tenants", sa.Column("schema_revision", sa.String(64), nullable=True))
    op.add_column("platform_tenants", sa.Column("provisioning_attempts", sa.Integer(), nullable=False, server_default="0"))


def downgrade():
    op.drop_column("platform_tenants", "provisioning_attempts")
    op.drop_column("platform_tenants", "schema_revision")
    op.drop_column("platform_tenants", "provisioning_error")
