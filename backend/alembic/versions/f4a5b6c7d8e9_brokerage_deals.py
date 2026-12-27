"""brokerage deals: deals with independent buyer/seller legs, cancellation, amount audit trail

Revision ID: f4a5b6c7d8e9
Revises: 1cb029f9b34b
Create Date: 2026-12-25 20:41:15.015138

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'f4a5b6c7d8e9'
down_revision: Union[str, Sequence[str], None] = '1cb029f9b34b'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('brokerage_deals',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('owner_id', sa.Uuid(), nullable=False),
    sa.Column('reference', sa.String(length=50), nullable=False),
    sa.Column('deal_date', sa.Date(), nullable=False),
    sa.Column('buyer_name', sa.String(length=255), nullable=False),
    sa.Column('seller_name', sa.String(length=255), nullable=False),
    sa.Column('buyer_customer_id', sa.Uuid(), nullable=True),
    sa.Column('seller_supplier_id', sa.Uuid(), nullable=True),
    sa.Column('quality', sa.String(length=100), nullable=False),
    sa.Column('sieve', sa.String(length=100), nullable=False),
    sa.Column('pieces', sa.Integer(), nullable=True),
    sa.Column('carats', sa.Numeric(precision=14, scale=3), nullable=True),
    sa.Column('rate', sa.Numeric(precision=14, scale=2), nullable=True),
    sa.Column('deal_value', sa.Numeric(precision=14, scale=2), nullable=False),
    sa.Column('notes', sa.String(length=500), nullable=False),
    sa.Column('status', sa.String(length=10), nullable=False),
    sa.Column('cancelled_at', sa.DateTime(), nullable=True),
    sa.Column('cancel_reason', sa.String(length=255), nullable=True),
    sa.Column('created_at', sa.DateTime(), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint("status IN ('active', 'cancelled')", name='ck_deals_status'),
    sa.CheckConstraint('deal_value > 0', name='ck_deals_value'),
    sa.ForeignKeyConstraint(['buyer_customer_id'], ['customers.id'], ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['owner_id'], ['owners.id'], ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['seller_supplier_id'], ['suppliers.id'], ondelete='RESTRICT'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('owner_id', 'reference', name='uq_deals_owner_reference')
    )
    op.create_index(op.f('ix_brokerage_deals_owner_id'), 'brokerage_deals', ['owner_id'], unique=False)
    op.create_table('amount_changes',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('obligation_id', sa.Uuid(), nullable=False),
    sa.Column('old_amount', sa.Numeric(precision=14, scale=2), nullable=False),
    sa.Column('new_amount', sa.Numeric(precision=14, scale=2), nullable=False),
    sa.Column('reason', sa.String(length=255), nullable=True),
    sa.Column('changed_at', sa.DateTime(), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['obligation_id'], ['obligations.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_amount_changes_obligation_id'), 'amount_changes', ['obligation_id'], unique=False)
    op.add_column('obligations', sa.Column('deal_id', sa.Uuid(), nullable=True))
    op.add_column('obligations', sa.Column('leg', sa.String(length=6), nullable=True))
    op.add_column('obligations', sa.Column('route', sa.String(length=24), nullable=True))
    op.add_column('obligations', sa.Column('cancelled_at', sa.DateTime(), nullable=True))
    op.create_index(op.f('ix_obligations_deal_id'), 'obligations', ['deal_id'], unique=False)
    op.create_unique_constraint('uq_obligations_deal_leg', 'obligations', ['deal_id', 'leg'])
    op.create_foreign_key('fk_obligations_deal', 'obligations', 'brokerage_deals', ['deal_id'], ['id'], ondelete='RESTRICT')
    op.create_check_constraint('ck_obligations_leg', 'obligations', "leg IS NULL OR leg IN ('buyer', 'seller')")
    op.create_check_constraint(
        'ck_obligations_route', 'obligations',
        "route IS NULL OR route IN ('customer_to_owner', 'customer_to_supplier', 'supplier_to_owner', 'supplier_to_customer')")
    op.create_check_constraint('ck_obligations_deal_leg', 'obligations', '(deal_id IS NULL) = (leg IS NULL)')


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint('ck_obligations_deal_leg', 'obligations', type_='check')
    op.drop_constraint('ck_obligations_route', 'obligations', type_='check')
    op.drop_constraint('ck_obligations_leg', 'obligations', type_='check')
    op.drop_constraint('fk_obligations_deal', 'obligations', type_='foreignkey')
    op.drop_constraint('uq_obligations_deal_leg', 'obligations', type_='unique')
    op.drop_index(op.f('ix_obligations_deal_id'), table_name='obligations')
    op.drop_column('obligations', 'cancelled_at')
    op.drop_column('obligations', 'route')
    op.drop_column('obligations', 'leg')
    op.drop_column('obligations', 'deal_id')
    op.drop_index(op.f('ix_amount_changes_obligation_id'), table_name='amount_changes')
    op.drop_table('amount_changes')
    op.drop_index(op.f('ix_brokerage_deals_owner_id'), table_name='brokerage_deals')
    op.drop_table('brokerage_deals')
