"""Each company has its own manager; "admin" becomes the platform owner.

- New role kind and user role "manager": belongs to one company and may do everything
  there, including changing supervisors' permissions.
- The built-in "Admin" role is renamed "Platform owner": above all companies, it creates
  companies and their first manager.

Revision ID: 0019
Revises: 0018
"""

import sqlalchemy as sa
from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None

ROLES_OLD = "role IN ('patient', 'caregiver', 'admin', 'supervisor', 'pending')"
ROLES_NEW = "role IN ('patient', 'caregiver', 'admin', 'manager', 'supervisor', 'pending')"
KINDS_OLD = "kind IN ('patient', 'caregiver', 'supervisor', 'admin')"
KINDS_NEW = "kind IN ('patient', 'caregiver', 'supervisor', 'manager', 'admin')"


def upgrade() -> None:
    op.drop_constraint("users_role_valid", "users", type_="check")
    op.create_check_constraint("users_role_valid", "users", ROLES_NEW)
    op.drop_constraint("roles_kind_valid", "roles", type_="check")
    op.create_check_constraint("roles_kind_valid", "roles", KINDS_NEW)
    op.create_check_constraint("users_manager_has_company", "users",
                               "role <> 'manager' OR organization_id IS NOT NULL OR NOT is_active")
    conn = op.get_bind()
    conn.execute(sa.text(
        "INSERT INTO roles (name, kind, description, is_system) VALUES "
        "('Manager', 'manager', 'Runs one care company: every permission there, including "
        "supervisors'' permissions', true)"))
    conn.execute(sa.text(
        "UPDATE permissions SET description = 'Give or remove permissions for one person "
        "(supervisors: patients and caregivers; managers: supervisors too)' WHERE code = 'permissions.grant'"))
    conn.execute(sa.text(
        "UPDATE roles SET name = 'Platform owner', "
        "description = 'Above all companies: creates companies and their first manager' "
        "WHERE kind = 'admin' AND is_system AND name = 'Admin'"))


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text(
        "UPDATE permissions SET description = 'Give or remove permissions for one person "
        "(supervisors: patients and caregivers; admins: supervisors too)' WHERE code = 'permissions.grant'"))
    conn.execute(sa.text("UPDATE roles SET name = 'Admin', "
                         "description = 'Platform administrator (every permission)' "
                         "WHERE kind = 'admin' AND is_system AND name = 'Platform owner'"))
    # Managers become supervisors again.
    conn.execute(sa.text(
        "UPDATE users SET role = 'supervisor', "
        "role_id = (SELECT id FROM roles WHERE kind = 'supervisor' AND is_system) WHERE role = 'manager'"))
    conn.execute(sa.text("DELETE FROM roles WHERE kind = 'manager'"))
    op.drop_constraint("users_manager_has_company", "users", type_="check")
    op.drop_constraint("roles_kind_valid", "roles", type_="check")
    op.create_check_constraint("roles_kind_valid", "roles", KINDS_OLD)
    op.drop_constraint("users_role_valid", "users", type_="check")
    op.create_check_constraint("users_role_valid", "users", ROLES_OLD)
