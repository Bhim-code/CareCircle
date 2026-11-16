"""Signatures, doses given by caregivers, company shifts and shift notes.

- users.initials / signature / signature_set_at: how a person signs records. Initials are
  unique in a company.
- reminders.given_by / skipped_by / skip_reason: a caregiver gave the dose, or recorded
  that the patient refused it (null: the patient did it in the app).
- organizations.shifts: the company's care shifts.
- shift_notes: one signed note per shift, per client.
- Permissions medicines.give and shiftnotes.write (caregivers and supervisors) and
  shiftnotes.correct (supervisors).

Revision ID: 0021
Revises: 0020
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None

SHIFTS = ('[{"start": "07:00", "end": "15:00"}, {"start": "15:00", "end": "23:00"}, '
          '{"start": "23:00", "end": "07:00"}]')
PERMISSIONS = {
    "medicines.give": ("Record a dose as given, or refused by the patient, for linked patients",
                       ("caregiver", "supervisor", "admin")),
    "shiftnotes.write": ("Write and sign a note for each shift: how the client was",
                         ("caregiver", "supervisor", "admin")),
    "shiftnotes.correct": ("Correct shift notes, and change people's initials and signatures",
                           ("supervisor", "admin")),
}


def _user_fk(name: str, nullable: bool = True, ondelete: str = "SET NULL") -> sa.Column:
    return sa.Column(name, UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete=ondelete), nullable=nullable)


def upgrade() -> None:
    op.add_column("users", sa.Column("initials", sa.String(4)))
    op.add_column("users", sa.Column("signature", sa.String(60)))
    op.add_column("users", sa.Column("signature_set_at", sa.DateTime(timezone=True)))
    op.create_check_constraint("users_initials_letters", "users", "initials IS NULL OR initials ~ '^[A-Za-z]{1,4}$'")
    op.create_index("users_initials_unique", "users", ["organization_id", sa.text("upper(initials)")], unique=True,
                    postgresql_where=sa.text("initials IS NOT NULL"))

    op.add_column("reminders", _user_fk("given_by"))
    op.add_column("reminders", _user_fk("skipped_by"))
    op.add_column("reminders", sa.Column("skip_reason", sa.String(200)))

    op.add_column("organizations", sa.Column("shifts", JSONB, nullable=False,
                                             server_default=sa.text(f"'{SHIFTS}'::jsonb")))

    op.create_table(
        "shift_notes",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        _user_fk("patient_id", nullable=False, ondelete="CASCADE"),
        sa.Column("day", sa.Date, nullable=False),
        sa.Column("shift_start", sa.Time, nullable=False),
        sa.Column("shift_end", sa.Time, nullable=False),
        sa.Column("mood", sa.String(15)),
        sa.Column("text", sa.String(2000), nullable=False),
        _user_fk("written_by", nullable=False, ondelete="RESTRICT"),
        sa.Column("written_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("signed_initials", sa.String(4), nullable=False),
        sa.Column("signed_signature", sa.String(60), nullable=False),
        _user_fk("corrected_by", ondelete="RESTRICT"),
        sa.Column("corrected_at", sa.DateTime(timezone=True)),
        sa.Column("correction_reason", sa.String(200)),
        sa.Column("original_text", sa.String(2000)),
        sa.CheckConstraint("length(trim(text)) > 0", name="shift_notes_text_not_blank"),
        sa.CheckConstraint("mood IS NULL OR mood IN ('settled', 'restless', 'upset', 'asleep')",
                           name="shift_notes_mood_valid"),
        sa.CheckConstraint("corrected_at IS NULL OR length(trim(coalesce(correction_reason, ''))) > 0",
                           name="shift_notes_correction_has_reason"),
    )
    op.create_index("shift_notes_patient_day_idx", "shift_notes", ["patient_id", "day"])

    conn = op.get_bind()
    for code, (description, kinds) in PERMISSIONS.items():
        conn.execute(sa.text("INSERT INTO permissions (code, description) VALUES (:c, :d)"),
                     {"c": code, "d": description})
        conn.execute(sa.text(
            "INSERT INTO role_permissions (role_id, permission_id) "
            "SELECT r.id, p.id FROM roles r, permissions p "
            "WHERE (r.is_system OR r.kind = 'admin') AND r.kind = ANY(:kinds) AND p.code = :c"),
            {"kinds": list(kinds), "c": code})


def downgrade() -> None:
    op.execute("DELETE FROM permissions WHERE code IN ('medicines.give', 'shiftnotes.write', 'shiftnotes.correct')")
    op.drop_index("shift_notes_patient_day_idx", table_name="shift_notes")
    op.drop_table("shift_notes")
    op.drop_column("organizations", "shifts")
    op.drop_column("reminders", "skip_reason")
    op.drop_column("reminders", "skipped_by")
    op.drop_column("reminders", "given_by")
    op.drop_index("users_initials_unique", table_name="users")
    op.drop_constraint("users_initials_letters", "users", type_="check")
    op.drop_column("users", "signature_set_at")
    op.drop_column("users", "signature")
    op.drop_column("users", "initials")
