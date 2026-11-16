"""Demo care records for the exports: run after app.seed (it runs this itself on a fresh load).

    python -m app.seed_care_records

Adds to Harbour Home Care a care team on rotation, with signatures (Sara Rai and Sam
Rivera show how matching initials get an extra letter), and about five weeks of:
- Bob Fisher's doses given by the team (a few missed, refused or skipped),
- care tasks marked by whoever was on shift,
- shift notes for every shift (one missing, one written late, one corrected by Sue).
Then the supervisor's export page has a full month to show.
"""

import random
import sys
from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_password
from app.db.models import (
    CareLink,
    CareTask,
    Medicine,
    Organization,
    Reminder,
    Role,
    ShiftNote,
    TaskCompletion,
    User,
    UserPreferences,
)
from app.db.session import get_engine
from app.services import signatures

DOMAIN = "demo.carecircle.test"
PASSWORD = "demo1234"
TZ = "America/St_Johns"
DAYS = 40

# name, shift start (the team works on rotation; some are on call)
TEAM = [("Urmila Khadka", "07:00"), ("Sara Rai", "07:00"), ("Kiran Pun", "07:00"),
        ("Sam Rivera", "15:00"), ("Jo Murphy", "15:00"), ("Linh Nguyen", "15:00"),
        ("Ben Thomas", "23:00"), ("Yusuf Lee", "23:00")]
NOTES = {
    "07:00": ["Cheerful at breakfast and ate everything. Did his exercises with me and walked to the garden.",
              "Quiet morning. Needed help with buttons after his shower. Read the paper and had a nap at 11.",
              "A little restless before lunch when the TV was loud; I turned it down and he settled.",
              "Refused his shower at first and said the water was cold. Tried again with warmer water and he agreed.",
              "Good morning. Talked about his time at the harbour. Ate soup and half a sandwich for lunch."],
    "15:00": ["Calm evening. His daughter visited from 4 to 5 pm and he enjoyed it. Ate all his dinner.",
              "Asked for his wife twice after dinner; we looked at photos together and he settled. In bed at 9:30.",
              "Watched the news and did a puzzle. Ate most of his dinner. Settled to bed without help.",
              "Upset when the curtains were closed early. Opened them again and walked in the garden. Calm after.",
              "Settled evening, no concerns. Drank well. Took his evening tablets with yoghurt."],
    "23:00": ["Slept well. Checked every two hours; asleep each time.",
              "Woke at 2:15 am and went to the front door, saying he was going to work. Walked him back to bed.",
              "Up once to use the bathroom at 3 am, back to sleep quickly.",
              "Restless from 1 to 2 am, asked what day it was. Warm milk helped. Slept until 6:30.",
              "Settled night, no concerns."],
}


def _person(db: Session, name: str, company: Organization, password_hash: str) -> User:
    email = f"team.{name.split()[0].lower()}.{name.split()[-1].lower()}@{DOMAIN}"
    found = db.scalar(select(User).where(User.email == email))
    if found:
        return found
    user = User(email=email, name=name, role="caregiver", password_hash=password_hash, timezone=TZ,
                organization_id=company.id,
                role_id=db.scalar(select(Role.id).where(Role.is_system, Role.kind == "caregiver")))
    db.add(user)
    db.flush()
    db.add(UserPreferences(user_id=user.id))
    return user


def _sign(db: Session, user: User, now: datetime) -> None:
    if user.signature_set_at is None:
        user.initials = signatures.suggest(user.name, signatures.taken_initials(db, user.organization_id, user.id))
        first, *rest = user.name.split()
        user.signature = f"{first[0]}. {rest[-1]}" if rest else first
        user.signature_set_at = now - timedelta(days=DAYS + 5)
        db.flush()


def seed_care_records() -> None:
    if get_settings().environment == "production":
        sys.exit("Refusing to load demo data into a production database.")
    rng = random.Random(11)
    tz = ZoneInfo(TZ)
    now = datetime.now(UTC)
    today = now.astimezone(tz).date()
    with Session(get_engine()) as db:
        company = db.scalar(select(Organization).where(Organization.name == "Harbour Home Care"))
        bob = db.scalar(select(User).where(User.email == f"bob@{DOMAIN}"))
        if company is None or bob is None:
            sys.exit("Load the demo first: python -m app.seed")
        if db.scalar(select(ShiftNote.id).where(ShiftNote.patient_id == bob.id).limit(1)):
            sys.exit("Demo care records are already loaded.")
        password_hash = hash_password(PASSWORD)
        start = today - timedelta(days=DAYS)
        bob.created_at = min(bob.created_at, datetime.combine(start, time(0), tzinfo=tz))

        # The team, signed, and assigned to Bob.
        team = {}
        for name, shift in TEAM:
            person = _person(db, name, company, password_hash)
            _sign(db, person, now)
            team.setdefault(shift, []).append(person)
            if not db.scalar(select(CareLink.id).where(CareLink.patient_id == bob.id, CareLink.caregiver_id == person.id,
                                                       CareLink.status == "active")):
                db.add(CareLink(patient_id=bob.id, caregiver_id=person.id, invited_email=person.email,
                                status="active", accepted_at=now - timedelta(days=DAYS + 1)))
        for email in (f"sam@{DOMAIN}", f"sue@{DOMAIN}", f"mia@{DOMAIN}"):
            user = db.scalar(select(User).where(User.email == email))
            if user:
                _sign(db, user, now)
        sue = db.scalar(select(User).where(User.email == f"sue@{DOMAIN}"))

        def on_shift(day, hhmm: str) -> User:
            """Who worked that shift: the team rotates day by day."""
            crew = team["07:00" if "07:00" <= hhmm < "15:00" else "15:00" if "15:00" <= hhmm < "23:00" else "23:00"]
            return crew[day.toordinal() % len(crew)]

        # Bob's medicines: a month of doses given by whoever was on shift.
        plans = [("Metformin", "500 mg, 1 tablet with food", ["08:00", "20:00"]),
                 ("Lisinopril", "10 mg, 1 tablet", ["08:00"]),
                 ("Vitamin D", "1000 IU, 1 capsule", ["12:00"])]
        meds = list(db.scalars(select(Medicine).where(Medicine.patient_id == bob.id)))
        for name, dosage, times in plans:
            if not any(m.name == name for m in meds):
                med = Medicine(patient_id=bob.id, name=name, dosage=dosage, times=times, start_date=start,
                               created_at=now - timedelta(days=DAYS + 1), added_by=sue.id if sue else None)
                db.add(med)
                meds.append(med)
        db.flush()
        for med in meds:
            med.start_date = min(med.start_date, start)
            med.created_at = min(med.created_at, now - timedelta(days=DAYS + 1))
            have = {r.scheduled_at for r in db.scalars(select(Reminder).where(Reminder.medicine_id == med.id))}
            day = start
            while day <= today + timedelta(days=1):
                for hhmm in med.times:
                    at = datetime.combine(day, time.fromisoformat(hhmm), tzinfo=tz).astimezone(UTC)
                    if at not in have:
                        db.add(Reminder(patient_id=bob.id, medicine_id=med.id, scheduled_at=at))
                day += timedelta(days=1)
        db.flush()
        for r in db.scalars(select(Reminder).where(Reminder.patient_id == bob.id, Reminder.scheduled_at < now - timedelta(hours=1))):
            if r.given_by or r.skipped_by:
                continue
            local = r.scheduled_at.astimezone(tz)
            who = on_shift(local.date(), local.strftime("%H:%M"))
            roll = rng.random()
            if roll < 0.04:  # missed
                r.acknowledged_at = None
            elif roll < 0.07:
                r.acknowledged_at, r.skipped_at, r.skipped_by = None, r.scheduled_at + timedelta(minutes=10), who.id
                r.skip_reason = "Refused: said he felt sick"
            else:
                r.acknowledged_at = r.scheduled_at + timedelta(minutes=rng.randint(0, 25))
                r.given_by, r.skipped_at = who.id, None

        # Bob's care tasks, marked by whoever was on shift.
        for title, at, grace in (("Morning personal care", time(8, 30), 60), ("Short walk", time(15, 30), 60),
                                 ("Night check", time(23, 30), 60)):
            task = db.scalar(select(CareTask).where(CareTask.patient_id == bob.id, CareTask.title == title))
            if task is None:
                task = CareTask(patient_id=bob.id, title=title, time_of_day=at, days=[1, 2, 3, 4, 5, 6, 7],
                                start_date=start, grace_minutes=grace, created_by=sue.id if sue else None,
                                created_at=now - timedelta(days=DAYS + 1))
                db.add(task)
                db.flush()
            for back in range(DAYS, 0, -1):
                day = today - timedelta(days=back)
                if db.scalar(select(TaskCompletion.id).where(TaskCompletion.task_id == task.id, TaskCompletion.day == day)):
                    continue
                roll = rng.random()
                if roll < 0.05:
                    continue  # nobody marked it
                who = on_shift(day, at.strftime("%H:%M"))
                due = datetime.combine(day, at, tzinfo=tz).astimezone(UTC)
                if roll < 0.1:
                    db.add(TaskCompletion(patient_id=bob.id, task_id=task.id, day=day, status="skipped",
                                          reason="Client refused", done_by=who.id, done_at=due + timedelta(minutes=5)))
                else:
                    late = roll > 0.9
                    db.add(TaskCompletion(patient_id=bob.id, task_id=task.id, day=day, status="done", done_by=who.id,
                                          done_at=due + timedelta(minutes=rng.randint(70, 110) if late else rng.randint(0, 40))))

        # A shift note for every shift.
        shifts = [(time(7), time(15)), (time(15), time(23)), (time(23), time(7))]
        missing_day = today - timedelta(days=4)
        for back in range(DAYS, -1, -1):
            day = today - timedelta(days=back)
            for begin, end in shifts:
                end_at = datetime.combine(day + timedelta(days=1) if end <= begin else day, end, tzinfo=tz)
                if end_at.astimezone(UTC) > now:
                    continue
                if day == missing_day and begin == time(15):
                    continue  # one shift with no note
                who = on_shift(day, begin.strftime("%H:%M"))
                written = end_at - timedelta(minutes=rng.randint(5, 25))
                if back == 6 and begin == time(7):
                    written = end_at + timedelta(hours=5)  # written late
                text = rng.choice(NOTES[begin.strftime("%H:%M")])
                lowered = text.lower()
                mood = ("upset" if "upset" in lowered else "restless" if "restless" in lowered or "door" in lowered
                        else "asleep" if begin == time(23) else "settled")
                note = ShiftNote(patient_id=bob.id, day=day, shift_start=begin, shift_end=end, mood=mood, text=text,
                                 written_by=who.id, written_at=written.astimezone(UTC), signed_initials=who.initials,
                                 signed_signature=who.signature)
                if back == 9 and begin == time(23) and sue:
                    note.original_text = "Woke at 2:30 am and went to the front door. Walked him back to bed."
                    note.text = "Woke at 2:15 am and went to the front door. Walked him back to bed."
                    note.corrected_by, note.corrected_at = sue.id, written.astimezone(UTC) + timedelta(hours=8)
                    note.correction_reason = "Checked against the door alarm log."
                db.add(note)
        db.commit()
    print("Demo care records loaded: a care team on rotation with signatures, and about five weeks of "
          "Bob Fisher's doses, care tasks and shift notes. Open Bob in the admin panel and press Export.")


if __name__ == "__main__":
    seed_care_records()
