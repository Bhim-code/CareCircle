"""Medicines are managed by the care team: dosage, who added it, permission medicines.manage.

Revision ID: 0011
Revises: 0010
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None

DESCRIPTION = ("Add medicines, change their dosage and stop them (linked patients in the app; "
               "the company's patients in the admin panel)")


def upgrade() -> None:
    op.add_column("medicines", sa.Column("dosage", sa.String(length=100), nullable=True))
    op.add_column("medicines", sa.Column("added_by", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key("medicines_added_by_fkey", "medicines", "users", ["added_by"], ["id"],
                          ondelete="SET NULL")
    conn = op.get_bind()
    conn.execute(sa.text("INSERT INTO permissions (code, description) VALUES ('medicines.manage', :d)"),
                 {"d": DESCRIPTION})
    # On by default for the built-in caregiver, supervisor and admin roles (not patients).
    conn.execute(sa.text(
        "INSERT INTO role_permissions (role_id, permission_id) "
        "SELECT r.id, p.id FROM roles r, permissions p "
        "WHERE r.is_system AND r.kind IN ('caregiver', 'supervisor', 'admin') "
        "AND p.code = 'medicines.manage'"))


def downgrade() -> None:
    op.execute("DELETE FROM permissions WHERE code = 'medicines.manage'")
    op.drop_constraint("medicines_added_by_fkey", "medicines", type_="foreignkey")
    op.drop_column("medicines", "added_by")
    op.drop_column("medicines", "dosage")
