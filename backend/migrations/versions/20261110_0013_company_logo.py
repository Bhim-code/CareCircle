"""Companies can have a logo.

Revision ID: 0013
Revises: 0012
"""

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("organizations", sa.Column("logo_key", sa.String(100)))


def downgrade() -> None:
    op.drop_column("organizations", "logo_key")
