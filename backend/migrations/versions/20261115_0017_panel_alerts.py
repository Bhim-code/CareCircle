"""Missed-dose alerts also go to the supervisor's bell on the admin panel ("panel" channel).

Revision ID: 0017
Revises: 0016
"""

from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("alerts_sent_channel_valid", "alerts_sent", type_="check")
    op.create_check_constraint("alerts_sent_channel_valid", "alerts_sent",
                               "channel IN ('email', 'call', 'push', 'panel')")


def downgrade() -> None:
    op.execute("DELETE FROM alerts_sent WHERE channel = 'panel'")
    op.drop_constraint("alerts_sent_channel_valid", "alerts_sent", type_="check")
    op.create_check_constraint("alerts_sent_channel_valid", "alerts_sent",
                               "channel IN ('email', 'call', 'push')")
