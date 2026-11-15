"""A manager can take a role permission away from one person.

Revision ID: 0015
Revises: 0014
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None

GRANT = "Give or remove permissions for one person (supervisors: patients and caregivers; admins: supervisors too)"
OLD_GRANT = "Give or remove a person's extra permissions"


def upgrade() -> None:
    op.create_table(
        "user_permission_revocations",
        sa.Column("user_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("permission_id", sa.Integer(), sa.ForeignKey("permissions.id", ondelete="CASCADE"),
                  primary_key=True),
        sa.Column("revoked_by", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.execute(sa.text("UPDATE permissions SET description = :d WHERE code = 'permissions.grant'")
               .bindparams(d=GRANT))


def downgrade() -> None:
    op.execute(sa.text("UPDATE permissions SET description = :d WHERE code = 'permissions.grant'")
               .bindparams(d=OLD_GRANT))
    op.drop_table("user_permission_revocations")
