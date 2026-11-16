"""Supervisors assign caregivers to patients from the admin panel (permission links.manage).

Revision ID: 0018
Revises: 0017
"""

import sqlalchemy as sa
from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None

DESCRIPTION = "Assign caregivers to patients, and remove them"


def upgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("INSERT INTO permissions (code, description) VALUES ('links.manage', :d)"),
                 {"d": DESCRIPTION})
    # On by default for supervisors and admins. Only an admin can take it away from a
    # supervisor (the Supervisor role on Roles & permissions, or one supervisor on People)
    # and give it back.
    conn.execute(sa.text(
        "INSERT INTO role_permissions (role_id, permission_id) "
        "SELECT r.id, p.id FROM roles r, permissions p "
        "WHERE (r.is_system AND r.kind = 'supervisor' OR r.kind = 'admin') AND p.code = 'links.manage'"))


def downgrade() -> None:
    op.execute("DELETE FROM permissions WHERE code = 'links.manage'")
