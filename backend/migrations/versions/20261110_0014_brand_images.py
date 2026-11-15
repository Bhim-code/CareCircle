"""CareCircle's own logo can be changed by an admin (served at /branding).

Revision ID: 0014
Revises: 0013
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "brand_images",
        sa.Column("kind", sa.String(10), primary_key=True),
        sa.Column("image_key", sa.String(100), nullable=False),
        sa.Column("updated_by", UUID(as_uuid=True),
                  sa.ForeignKey("users.id", ondelete="SET NULL", name="brand_images_updated_by_fkey")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("kind IN ('logo', 'mark')", name="brand_images_kind_valid"),
    )


def downgrade() -> None:
    op.drop_table("brand_images")
