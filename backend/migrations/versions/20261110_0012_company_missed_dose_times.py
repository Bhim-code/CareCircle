"""Each company sets when a dose counts as missed and when supervisors are alerted.

Revision ID: 0012
Revises: 0011
"""

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None

DESCRIPTION = "Change the company's settings, such as when a dose counts as missed"


def upgrade() -> None:
    op.add_column("organizations", sa.Column("missed_dose_after_minutes", sa.Integer(),
                                             nullable=False, server_default=sa.text("10")))
    op.add_column("organizations", sa.Column("missed_dose_escalate_after_minutes", sa.Integer(),
                                             nullable=False, server_default=sa.text("5")))
    op.create_check_constraint("organizations_missed_dose_after_range", "organizations",
                               "missed_dose_after_minutes BETWEEN 1 AND 240")
    op.create_check_constraint("organizations_missed_dose_escalate_range", "organizations",
                               "missed_dose_escalate_after_minutes BETWEEN 0 AND 240")
    conn = op.get_bind()
    conn.execute(sa.text("INSERT INTO permissions (code, description) VALUES ('company.settings', :d)"),
                 {"d": DESCRIPTION})
    # On by default for the built-in supervisor and admin roles.
    conn.execute(sa.text(
        "INSERT INTO role_permissions (role_id, permission_id) "
        "SELECT r.id, p.id FROM roles r, permissions p "
        "WHERE r.is_system AND r.kind IN ('supervisor', 'admin') AND p.code = 'company.settings'"))


def downgrade() -> None:
    op.execute("DELETE FROM permissions WHERE code = 'company.settings'")
    op.drop_constraint("organizations_missed_dose_escalate_range", "organizations", type_="check")
    op.drop_constraint("organizations_missed_dose_after_range", "organizations", type_="check")
    op.drop_column("organizations", "missed_dose_escalate_after_minutes")
    op.drop_column("organizations", "missed_dose_after_minutes")
