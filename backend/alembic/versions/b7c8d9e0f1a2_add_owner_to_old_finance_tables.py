"""add owner_id to finance tables created before authentication

Does nothing on databases that already have the owner-scoped tables.
"""
from alembic import context, op
import sqlalchemy as sa

revision = "b7c8d9e0f1a2"
down_revision = "a1f2c3d4e5f6"
branch_labels = depends_on = None

TABLES = ("accounts", "obligations", "payments")


def scalar(sql):
    return op.get_bind().execute(sa.text(sql)).scalar()


def upgrade():
    inspector = sa.inspect(op.get_bind())
    old = [
        t for t in TABLES
        if "owner_id" not in {c["name"] for c in inspector.get_columns(t)}
    ]
    if not old:
        return

    if not any(scalar(f"SELECT count(*) FROM {t}") for t in TABLES):
        # Nothing to keep: rebuild from the owner-scoped migration.
        for t in ("payments", "due_date_changes", "obligations", "accounts"):
            op.drop_table(t)
        context.script.get_revision("0afe1361f0dd").module.upgrade()
        return

    if scalar("SELECT count(*) FROM owners") != 1:
        raise RuntimeError(
            "Old finance records need an owner. Sign in with Google once, "
            "then run 'alembic upgrade head' again."
        )

    for t in old:
        op.add_column(t, sa.Column("owner_id", sa.Uuid()))
        op.execute(f"UPDATE {t} SET owner_id = (SELECT id FROM owners)")
        op.alter_column(t, "owner_id", nullable=False)
        op.create_foreign_key(f"fk_{t}_owner", t, "owners", ["owner_id"], ["id"], ondelete="RESTRICT")
        op.create_index(f"ix_{t}_owner_id", t, ["owner_id"])

    op.create_unique_constraint("uq_accounts_id_owner", "accounts", ["id", "owner_id"])
    op.create_unique_constraint("uq_accounts_owner_name", "accounts", ["owner_id", "name"])
    op.create_unique_constraint("uq_obligations_id_owner", "obligations", ["id", "owner_id"])
    for column, table in (("account_id", "accounts"), ("obligation_id", "obligations")):
        op.create_foreign_key(
            f"fk_payments_{table[:-1]}_owner", "payments", table,
            [column, "owner_id"], ["id", "owner_id"],
        )
    op.create_index("ix_due_date_changes_obligation_id", "due_date_changes", ["obligation_id"])


def downgrade():
    pass
