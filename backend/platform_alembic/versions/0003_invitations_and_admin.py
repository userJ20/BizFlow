"""Add platform invitations, invitation requests, admin identities, and audit events."""

from alembic import op
import sqlalchemy as sa

revision = "0003_invitations_and_admin"
down_revision = "0002_tenant_lifecycle"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "platform_admin_identities",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("email", sa.String(320), nullable=False, unique=True),
        sa.Column("google_sub", sa.String(255), nullable=True, unique=True),
        sa.Column("display_name", sa.String(255), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_platform_admin_identities_email", "platform_admin_identities", ["email"])
    op.create_index("ix_platform_admin_identities_google_sub", "platform_admin_identities", ["google_sub"])

    op.create_table(
        "platform_invitations",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("business_name", sa.String(255), nullable=False),
        sa.Column("owner_name", sa.String(255), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("created_by", sa.String(320), nullable=False),
        sa.Column("accepted_by", sa.String(255), nullable=True),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("platform_tenants.id", ondelete="SET NULL"), nullable=True),
    )
    op.create_index("ix_platform_invitations_email", "platform_invitations", ["email"])
    op.create_index("ix_platform_invitations_token_hash", "platform_invitations", ["token_hash"])
    op.create_index("ix_platform_invitations_status", "platform_invitations", ["status"])

    op.create_table(
        "platform_invitation_requests",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("invitation_id", sa.String(36), sa.ForeignKey("platform_invitations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("requester_email", sa.String(320), nullable=False),
        sa.Column("requester_google_sub", sa.String(255), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reviewed_by", sa.String(320), nullable=True),
        sa.Column("rejection_reason", sa.String(500), nullable=True),
    )
    op.create_index("ix_platform_invitation_requests_invitation_id", "platform_invitation_requests", ["invitation_id"])
    op.create_index("ix_platform_invitation_requests_requester_email", "platform_invitation_requests", ["requester_email"])
    op.create_index("ix_platform_invitation_requests_status", "platform_invitation_requests", ["status"])

    op.create_table(
        "platform_audit_events",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("event_type", sa.String(80), nullable=False),
        sa.Column("actor_email", sa.String(320), nullable=False),
        sa.Column("target_type", sa.String(50), nullable=False),
        sa.Column("target_id", sa.String(64), nullable=False),
        sa.Column("details_json", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_platform_audit_events_event_type", "platform_audit_events", ["event_type"])
    op.create_index("ix_platform_audit_events_actor_email", "platform_audit_events", ["actor_email"])
    op.create_index("ix_platform_audit_events_target_id", "platform_audit_events", ["target_id"])


def downgrade():
    op.drop_table("platform_audit_events")
    op.drop_table("platform_invitation_requests")
    op.drop_table("platform_invitations")
    op.drop_table("platform_admin_identities")
