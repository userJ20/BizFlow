import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class PlatformBase(DeclarativeBase):
    pass


def platform_id() -> Mapped[str]:
    return mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))


class PlatformOwnerIdentity(PlatformBase):
    __tablename__ = "platform_owner_identities"

    id: Mapped[str] = platform_id()
    google_sub: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False, index=True)
    display_name: Mapped[str | None] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    assignment = relationship("TenantOwnerAssignment", back_populates="owner", uselist=False)


class PlatformTenant(PlatformBase):
    __tablename__ = "platform_tenants"

    id: Mapped[str] = platform_id()
    slug: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active", server_default="active")
    provisioning_error: Mapped[str | None] = mapped_column(String(500))
    schema_revision: Mapped[str | None] = mapped_column(String(64))
    provisioning_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    assignment = relationship("TenantOwnerAssignment", back_populates="tenant", uselist=False)
    database_config = relationship("TenantDatabaseConfig", back_populates="tenant", uselist=False)


class TenantOwnerAssignment(PlatformBase):
    __tablename__ = "tenant_owner_assignments"
    __table_args__ = (UniqueConstraint("owner_id", name="uq_tenant_owner_assignments_owner"),)

    tenant_id: Mapped[str] = mapped_column(ForeignKey("platform_tenants.id", ondelete="CASCADE"), primary_key=True)
    owner_id: Mapped[str] = mapped_column(ForeignKey("platform_owner_identities.id", ondelete="RESTRICT"), nullable=False)
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    tenant = relationship("PlatformTenant", back_populates="assignment")
    owner = relationship("PlatformOwnerIdentity", back_populates="assignment")


class TenantDatabaseConfig(PlatformBase):
    __tablename__ = "tenant_database_configs"

    tenant_id: Mapped[str] = mapped_column(ForeignKey("platform_tenants.id", ondelete="CASCADE"), primary_key=True)
    secret_ref: Mapped[str] = mapped_column(String(255), nullable=False)
    encrypted_connection_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    database_key: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    provider: Mapped[str] = mapped_column(String(50), nullable=False, default="environment", server_default="environment")

    tenant = relationship("PlatformTenant", back_populates="database_config")


class PlatformAdminIdentity(PlatformBase):
    __tablename__ = "platform_admin_identities"

    id: Mapped[str] = platform_id()
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False, index=True)
    google_sub: Mapped[str | None] = mapped_column(String(255), unique=True, nullable=True, index=True)
    display_name: Mapped[str | None] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class PlatformInvitation(PlatformBase):
    __tablename__ = "platform_invitations"

    id: Mapped[str] = platform_id()
    email: Mapped[str] = mapped_column(String(320), nullable=False, index=True)
    business_name: Mapped[str] = mapped_column(String(255), nullable=False)
    owner_name: Mapped[str] = mapped_column(String(255), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending", server_default="pending", index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    created_by: Mapped[str] = mapped_column(String(320), nullable=False)
    accepted_by: Mapped[str | None] = mapped_column(String(255))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    tenant_id: Mapped[str | None] = mapped_column(ForeignKey("platform_tenants.id", ondelete="SET NULL"), nullable=True)


class PlatformInvitationRequest(PlatformBase):
    __tablename__ = "platform_invitation_requests"

    id: Mapped[str] = platform_id()
    invitation_id: Mapped[str] = mapped_column(ForeignKey("platform_invitations.id", ondelete="CASCADE"), nullable=False, index=True)
    requester_email: Mapped[str] = mapped_column(String(320), nullable=False, index=True)
    requester_google_sub: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending", server_default="pending", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewed_by: Mapped[str | None] = mapped_column(String(320))
    rejection_reason: Mapped[str | None] = mapped_column(String(500))


class PlatformAuditEvent(PlatformBase):
    __tablename__ = "platform_audit_events"

    id: Mapped[str] = platform_id()
    event_type: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    actor_email: Mapped[str] = mapped_column(String(320), nullable=False, index=True)
    target_type: Mapped[str] = mapped_column(String(50), nullable=False)
    target_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    details_json: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
