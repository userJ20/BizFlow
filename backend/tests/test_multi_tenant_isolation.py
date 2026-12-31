import uuid

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker

from app.db.base import Base
from app.models.customer import Customer
from app.models.owner import Owner
from app.models.supplier import Supplier
from app.platform.models import (
    PlatformBase,
    PlatformOwnerIdentity,
    PlatformTenant,
    TenantDatabaseConfig,
    TenantOwnerAssignment,
)
from app.platform.owner_mapping import resolve_tenant_local_owner
from app.platform.resolution import resolve_tenant_for_google_sub


@pytest.fixture()
def two_tenants(tmp_path):
    platform_engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    PlatformBase.metadata.create_all(platform_engine)
    PlatformSession = sessionmaker(bind=platform_engine, autoflush=False, autocommit=False)

    db_a_path = tmp_path / "tenant_a.db"
    db_b_path = tmp_path / "tenant_b.db"
    eng_a = create_engine(f"sqlite:///{db_a_path}", connect_args={"check_same_thread": False})
    eng_b = create_engine(f"sqlite:///{db_b_path}", connect_args={"check_same_thread": False})
    Base.metadata.create_all(eng_a)
    Base.metadata.create_all(eng_b)

    with PlatformSession() as pdb:
        t_a = PlatformTenant(slug="tenant-a", name="Tenant A", status="active")
        t_b = PlatformTenant(slug="tenant-b", name="Tenant B", status="active")
        o_a = PlatformOwnerIdentity(google_sub="sub-tenant-a", email="a@test.local", is_active=True)
        o_b = PlatformOwnerIdentity(google_sub="sub-tenant-b", email="b@test.local", is_active=True)
        pdb.add_all([t_a, t_b, o_a, o_b])
        pdb.flush()
        pdb.add_all([
            TenantOwnerAssignment(tenant_id=t_a.id, owner_id=o_a.id),
            TenantOwnerAssignment(tenant_id=t_b.id, owner_id=o_b.id),
            TenantDatabaseConfig(tenant_id=t_a.id, secret_ref="env:A", database_key=str(db_a_path)),
            TenantDatabaseConfig(tenant_id=t_b.id, secret_ref="env:B", database_key=str(db_b_path)),
        ])
        pdb.commit()

    with Session(eng_a) as sa:
        sa.add(Owner(google_sub="sub-tenant-a", email="a@test.local", display_name="Owner A"))
        sa.commit()
    with Session(eng_b) as sb:
        sb.add(Owner(google_sub="sub-tenant-b", email="b@test.local", display_name="Owner B"))
        sb.commit()

    yield PlatformSession, eng_a, eng_b

    eng_a.dispose()
    eng_b.dispose()
    platform_engine.dispose()


def test_two_tenants_resolve_isolated_databases_and_records(two_tenants):
    PlatformSession, eng_a, eng_b = two_tenants
    with PlatformSession() as pdb:
        ctx_a = resolve_tenant_for_google_sub(pdb, "sub-tenant-a")
        ctx_b = resolve_tenant_for_google_sub(pdb, "sub-tenant-b")
        assert ctx_a.tenant_id != ctx_b.tenant_id
        assert ctx_a.database_key != ctx_b.database_key

        owner_a_plat = pdb.get(PlatformOwnerIdentity, ctx_a.owner_id)
        owner_b_plat = pdb.get(PlatformOwnerIdentity, ctx_b.owner_id)

    with Session(eng_a) as sa, Session(eng_b) as sb:
        local_a = resolve_tenant_local_owner(sa, owner_a_plat, ctx_a)
        local_b = resolve_tenant_local_owner(sb, owner_b_plat, ctx_b)

        cust_id = uuid.uuid4()
        supp_id = uuid.uuid4()
        sa.add(Customer(id=cust_id, owner_id=local_a.id, name="Tenant A Secret Customer"))
        sa.add(Supplier(id=supp_id, owner_id=local_a.id, name="Tenant A Secret Supplier"))
        sa.commit()

        # Tenant B cannot see Tenant A's customer or supplier
        assert sb.scalar(select(Customer).where(Customer.id == cust_id)) is None
        assert sb.scalar(select(Supplier).where(Supplier.id == supp_id)) is None
        assert sa.scalar(select(Customer).where(Customer.id == cust_id)) is not None
