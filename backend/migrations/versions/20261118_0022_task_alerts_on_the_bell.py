"""Missed care tasks also go to the supervisor's bell on the admin panel ("panel" stage).

Revision ID: 0022
Revises: 0021
"""

from alembic import op

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("task_alerts_stage_valid", "task_alerts", type_="check")
    op.create_check_constraint("task_alerts_stage_valid", "task_alerts", "stage IN ('caregiver', 'supervisor', 'panel')")


def downgrade() -> None:
    op.execute("DELETE FROM task_alerts WHERE stage = 'panel'")
    op.drop_constraint("task_alerts_stage_valid", "task_alerts", type_="check")
    op.create_check_constraint("task_alerts_stage_valid", "task_alerts", "stage IN ('caregiver', 'supervisor')")
