"""Create the central platform tenant registry.

This revision belongs to platform_alembic and must never be applied to a
tenant business database or the existing single-database business database.
"""

from alembic import op
import sqlalchemy as sa

revision = "0001_platform_registry"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "platform_owner_identities",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("google_sub", sa.String(255), nullable=False),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("display_name", sa.String(255)),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("google_sub", name="uq_platform_owner_google_sub"),
        sa.UniqueConstraint("email", name="uq_platform_owner_email"),
    )
    op.create_index("ix_platform_owner_google_sub", "platform_owner_identities", ["google_sub"])
    op.create_index("ix_platform_owner_email", "platform_owner_identities", ["email"])
    op.create_table(
        "platform_tenants",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("slug", sa.String(80), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="active"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("slug", name="uq_platform_tenant_slug"),
    )
    op.create_index("ix_platform_tenant_slug", "platform_tenants", ["slug"])
    op.create_table(
        "tenant_owner_assignments",
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("platform_tenants.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("owner_id", sa.String(36), sa.ForeignKey("platform_owner_identities.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("assigned_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("owner_id", name="uq_tenant_owner_assignments_owner"),
    )
    op.create_table(
        "tenant_database_configs",
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("platform_tenants.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("secret_ref", sa.String(255), nullable=False),
        sa.Column("database_key", sa.String(255), nullable=False),
        sa.Column("provider", sa.String(50), nullable=False, server_default="environment"),
        sa.UniqueConstraint("database_key", name="uq_tenant_database_key"),
    )


def downgrade():
    op.drop_table("tenant_database_configs")
    op.drop_table("tenant_owner_assignments")
    op.drop_index("ix_platform_tenant_slug", table_name="platform_tenants")
    op.drop_table("platform_tenants")
    op.drop_index("ix_platform_owner_email", table_name="platform_owner_identities")
    op.drop_index("ix_platform_owner_google_sub", table_name="platform_owner_identities")
    op.drop_table("platform_owner_identities")
