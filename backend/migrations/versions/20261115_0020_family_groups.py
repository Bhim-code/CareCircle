"""Family groups: a family member signs up and runs their own group as its manager.

organizations.kind is "company" (made by the platform owner) or "family" (made at sign-up).
Company names stay unique; family names ("The Hendersons") may repeat.

Revision ID: 0020
Revises: 0019
"""

import sqlalchemy as sa
from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("organizations", sa.Column("kind", sa.String(10), nullable=False,
                                             server_default="company"))
    op.create_check_constraint("organizations_kind_valid", "organizations", "kind IN ('company', 'family')")
    op.drop_index("organizations_name_unique", table_name="organizations")
    op.create_index("organizations_name_unique", "organizations", [sa.text("lower(name)")], unique=True,
                    postgresql_where=sa.text("kind = 'company'"))


def downgrade() -> None:
    # Family groups with the same name as another group would break the unique name rule:
    # number them first.
    op.execute("""
        UPDATE organizations o SET name = o.name || ' (' || n.rn || ')'
        FROM (SELECT id, row_number() OVER (PARTITION BY lower(name) ORDER BY created_at) AS rn
              FROM organizations) n
        WHERE o.id = n.id AND n.rn > 1""")
    op.drop_index("organizations_name_unique", table_name="organizations")
    op.create_index("organizations_name_unique", "organizations", [sa.text("lower(name)")], unique=True)
    op.drop_constraint("organizations_kind_valid", "organizations", type_="check")
    op.drop_column("organizations", "kind")
