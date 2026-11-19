"""More demo data, so every page has something to show: run after app.seed and
app.seed_care_records (app.seed runs all three on a fresh load).

    python -m app.seed_more_demo

Adds to Harbour Home Care:
- four more clients (Margaret O'Neill, Joseph Walsh, Priya Sharma, Elsie Hart), each with
  profile details, assigned to the care team on rotation;
- a realistic list of medicines for every client (Ana and Bob get more too), with about
  five weeks of doses: given by the caregiver on shift (or by Ana herself), with a few
  missed or refused;
- a daily care plan for the new clients, with five weeks of tasks marked by whoever was on
  shift (a few late, skipped with a reason, or not done);
- a shift note for every shift for the new clients;
- profile details (date of birth, phone, emergency contact) for Ana and Bob if missing.

No photos: people show their initials. Safe to run again: it only adds what is missing, and
each run **brings the demo up to today** (the last two days of doses, care tasks and shift
notes are filled in, with a few left missed), so the overview never looks abandoned.
"""

import random
import sys
from datetime import UTC, date, datetime, time, timedelta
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
    UserProfile,
)
from app.db.session import get_engine

DOMAIN = "demo.carecircle.test"
PASSWORD = "demo1234"
TZ = "America/St_Johns"
DAYS = 40

# name, date of birth, phone, address, emergency contact, phone, notes
CLIENTS = [
    ("Margaret O'Neill", date(1942, 4, 9), "(709) 555-0181", "14 Ocean View Drive", "Claire O'Neill (daughter)",
     "(709) 555-0182", "Heart failure; weigh every morning. Takes warfarin: watch for bruising."),
    ("Joseph Walsh", date(1946, 11, 23), "(709) 555-0193", "3 Signal Hill Lane", "Tom Walsh (son)",
     "(709) 555-0194", "Type 2 diabetes on insulin. Check blood sugar before the evening injection."),
    ("Priya Sharma", date(1953, 2, 17), "(709) 555-0127", "88 Water Street, Apt 4", "Arjun Sharma (husband)",
     "(709) 555-0128", "Nerve pain in both feet. Prefers tea, not coffee."),
    ("Elsie Hart", date(1936, 7, 30), "(709) 555-0115", "21 Kenmount Road", "Ruth Hart (niece)",
     "(709) 555-0116", "Moderate dementia. Calmer with music in the evenings. Needs help to eat."),
]
EXTRA_PROFILE = {
    "Ana Patient": (date(1949, 6, 12), "(709) 555-0141", "7 Battery Road", "Luis Patient (son)", "(709) 555-0142",
                    "Manages her own medicines in the app; Sam checks in daily."),
    "Bob Fisher": (date(1941, 3, 12), "(709) 555-0150", "12 Harbour Road", "Karen Fisher (daughter)",
                   "(709) 555-0151", "Early dementia. Allergic to penicillin. Likes walks to the garden."),
}

# name, dosage and instructions, times
MEDICINES = {
    "Ana Patient": [("Amlodipine", "5 mg, 1 tablet", ["08:00"]),
                    ("Omeprazole", "20 mg, 1 capsule before breakfast", ["07:30"]),
                    ("Vitamin D3", "1000 IU, 1 tablet with lunch", ["12:00"])],
    "Bob Fisher": [("Donepezil", "5 mg, 1 tablet at bedtime", ["21:00"]),
                   ("Aspirin", "81 mg, 1 tablet with breakfast", ["08:00"])],
    "Margaret O'Neill": [("Levothyroxine", "50 mcg, 1 tablet on an empty stomach", ["07:00"]),
                         ("Furosemide", "40 mg, 1 tablet in the morning", ["08:00"]),
                         ("Warfarin", "3 mg, 1 tablet (check the INR chart)", ["18:00"]),
                         ("Calcium with vitamin D", "500 mg / 400 IU, 1 tablet with food", ["12:00", "18:00"])],
    "Joseph Walsh": [("Metoprolol", "25 mg, 1 tablet", ["08:00", "20:00"]),
                     ("Atorvastatin", "40 mg, 1 tablet at night", ["21:00"]),
                     ("Tamsulosin", "0.4 mg, 1 capsule after supper", ["19:00"]),
                     ("Insulin glargine", "18 units, injection under the skin", ["22:00"])],
    "Priya Sharma": [("Sertraline", "50 mg, 1 tablet with breakfast", ["08:00"]),
                     ("Gabapentin", "300 mg, 1 capsule", ["08:00", "14:00", "20:00"]),
                     ("Ferrous sulfate", "300 mg, 1 tablet with orange juice", ["12:00"])],
    "Elsie Hart": [("Memantine", "10 mg, 1 tablet", ["08:00", "20:00"]),
                   ("Quetiapine", "25 mg, 1 tablet at bedtime", ["21:00"]),
                   ("Senna", "8.6 mg, 2 tablets at bedtime", ["21:00"]),
                   ("Paracetamol", "500 mg, 2 tablets", ["08:00", "14:00", "20:00"])],
}

# title, time (None = any time), instructions
TASKS = [("Morning personal care", time(8, 30), "Wash, dress, teeth, and moisturise the feet."),
         ("Breakfast and fluids", time(9, 0), "Offer a full glass of water as well as tea."),
         ("Short walk or chair exercises", time(15, 0), "15 minutes; use the walker outdoors."),
         ("Supper", time(18, 0), "Soft diet; cut food small."),
         ("Night check", time(23, 30), "Check breathing, position and the call bell."),
         ("Tidy room and change bedding", None, "Bedding twice a week; laundry in the blue basket.")]

NOTES = {
    "07:00": ["Good morning. Ate a full breakfast and took all morning medicines with water.",
              "Washed and dressed with a little help. Read the paper and chatted about family.",
              "Quiet morning, a little tired. Rested after breakfast and drank well.",
              "Went for a short walk outside with me. Good appetite at lunch.",
              "Needed encouragement to get up. Brighter after a cup of tea."],
    "15:00": ["Settled afternoon. Family phoned and the call went well. Ate most of supper.",
              "Watched television and did a word search. Took evening medicines without fuss.",
              "A bit restless before supper; music helped. In bed by 9:30 pm.",
              "Calm evening, no concerns. Drank plenty and ate all of supper.",
              "Complained of sore knees; warm blanket helped. Settled after supper."],
    "23:00": ["Slept well. Checked every two hours; asleep each time.",
              "Up once at 3 am to use the bathroom, back to sleep quickly.",
              "Restless around 1 am, settled with a warm drink.",
              "Settled night, no concerns.",
              "Woke early at 5:30 am; sat in the chair until breakfast."],
}


def _profile(db: Session, user: User, dob, phone, address, contact, contact_phone, notes) -> None:
    profile = db.get(UserProfile, user.id)
    if profile is None:
        profile = UserProfile(user_id=user.id)
        db.add(profile)
    profile.date_of_birth = profile.date_of_birth or dob
    profile.phone = profile.phone or phone
    profile.address = profile.address or address
    profile.emergency_contact_name = profile.emergency_contact_name or contact
    profile.emergency_contact_phone = profile.emergency_contact_phone or contact_phone
    profile.notes = profile.notes or notes


def _carers(db: Session, patient_id) -> list[User]:
    return list(db.scalars(select(User).join(CareLink, CareLink.caregiver_id == User.id).where(
        CareLink.patient_id == patient_id, CareLink.status == "active", User.signature_set_at.is_not(None))
        .order_by(User.name)))


def _up_to_today(db: Session, rng: random.Random, tz: ZoneInfo, now: datetime, today: date) -> None:
    """Fill in the last two days for every demo client, as if the team had kept working."""
    from app.services import care_tasks as ct

    since = today - timedelta(days=2)
    patients = list(db.scalars(select(User).where(User.role == "patient", User.email.like(f"%@{DOMAIN}"),
                                                  User.organization_id.is_not(None))))
    for patient in patients:
        carers = _carers(db, patient.id)
        self_managed = patient.email == f"ana@{DOMAIN}"

        def on_shift(moment: datetime, carers: list[User] = carers) -> User | None:
            return carers[(moment.date().toordinal() + moment.hour // 8) % len(carers)] if carers else None
        # Doses: make sure they exist until tomorrow, then confirm the ones due.
        for med in db.scalars(select(Medicine).where(Medicine.patient_id == patient.id, Medicine.end_date.is_(None))):
            have = set(db.scalars(select(Reminder.scheduled_at).where(Reminder.medicine_id == med.id)))
            day = since
            while day <= today + timedelta(days=1):
                for hhmm in med.times:
                    at = datetime.combine(day, time.fromisoformat(hhmm), tzinfo=tz).astimezone(UTC)
                    if at not in have:
                        db.add(Reminder(patient_id=patient.id, medicine_id=med.id, scheduled_at=at))
                day += timedelta(days=1)
        db.flush()
        for dose in db.scalars(select(Reminder).where(
                Reminder.patient_id == patient.id, Reminder.acknowledged_at.is_(None), Reminder.skipped_at.is_(None),
                Reminder.scheduled_at >= datetime.combine(since, time(0), tzinfo=tz),
                Reminder.scheduled_at < now - timedelta(minutes=20))):
            if rng.random() < 0.05:
                continue  # left missed
            dose.acknowledged_at = dose.scheduled_at + timedelta(minutes=rng.randint(0, 15))
            carer = on_shift(dose.scheduled_at.astimezone(tz))
            if carer and (not self_managed or rng.random() > 0.85):
                dose.given_by = carer.id
        # Care tasks: mark the ones whose time has passed.
        day = since
        while day <= today:
            for o in ct.day_for(db, [patient], day, now)[0].occurrences:
                if o.completion or o.status not in ("missed",) or o.task is None or rng.random() < 0.05:
                    continue
                due = datetime.combine(day, o.task.time_of_day or time(12), tzinfo=tz)
                who = on_shift(due)
                if who:
                    db.add(TaskCompletion(patient_id=patient.id, task_id=o.task.id, day=day, status="done",
                                          done_by=who.id, done_at=(due + timedelta(minutes=rng.randint(0, 40)))
                                          .astimezone(UTC)))
            day += timedelta(days=1)
        # Shift notes, for clients who have them.
        if carers and db.scalar(select(ShiftNote.id).where(ShiftNote.patient_id == patient.id).limit(1)):
            written = set(db.execute(select(ShiftNote.day, ShiftNote.shift_start).where(
                ShiftNote.patient_id == patient.id, ShiftNote.day >= since)).all())
            day = since
            while day <= today:
                for begin, end in ((time(7), time(15)), (time(15), time(23)), (time(23), time(7))):
                    end_at = datetime.combine(day + timedelta(days=1) if end <= begin else day, end, tzinfo=tz)
                    if end_at > now or (day, begin) in written:
                        continue
                    who = on_shift(datetime.combine(day, begin, tzinfo=tz))
                    text = rng.choice(NOTES[begin.strftime("%H:%M")])
                    db.add(ShiftNote(patient_id=patient.id, day=day, shift_start=begin, shift_end=end,
                                     mood="restless" if "restless" in text.lower() else
                                     "asleep" if begin == time(23) else "settled", text=text, written_by=who.id,
                                     signed_initials=who.initials, signed_signature=who.signature,
                                     written_at=(end_at - timedelta(minutes=rng.randint(5, 25))).astimezone(UTC)))
                day += timedelta(days=1)


def seed_more_demo() -> None:
    if get_settings().environment == "production":
        sys.exit("Refusing to load demo data into a production database.")
    rng = random.Random(23)
    tz = ZoneInfo(TZ)
    now = datetime.now(UTC)
    today = now.astimezone(tz).date()
    start = today - timedelta(days=DAYS)
    with Session(get_engine()) as db:
        company = db.scalar(select(Organization).where(Organization.name == "Harbour Home Care"))
        sue = db.scalar(select(User).where(User.email == f"sue@{DOMAIN}"))
        if company is None or sue is None:
            sys.exit("Load the demo first: python -m app.seed")
        patient_role = db.scalar(select(Role.id).where(Role.is_system, Role.kind == "patient"))
        team = list(db.scalars(select(User).where(User.email.like(f"team.%@{DOMAIN}"), User.is_active)
                               .order_by(User.name)))
        if not team:
            sys.exit("Load the care team first: python -m app.seed_care_records")
        password_hash = hash_password(PASSWORD)

        # The new clients, each assigned to four of the team.
        clients: dict[str, User] = {}
        for k, (name, dob, phone, address, contact, contact_phone, notes) in enumerate(CLIENTS):
            email = f"{name.split()[0].lower()}.{name.split()[-1].lower().replace(chr(39), '')}@{DOMAIN}"
            user = db.scalar(select(User).where(User.email == email))
            if user is None:
                user = User(email=email, name=name, role="patient", role_id=patient_role, password_hash=password_hash,
                            timezone=TZ, organization_id=company.id,
                            created_at=datetime.combine(start, time(0), tzinfo=tz))
                db.add(user)
                db.flush()
                db.add(UserPreferences(user_id=user.id))
                for carer in (team[(k * 2 + i) % len(team)] for i in range(4)):
                    db.add(CareLink(patient_id=user.id, caregiver_id=carer.id, invited_email=carer.email,
                                    status="active", accepted_at=now - timedelta(days=DAYS + 1)))
            _profile(db, user, dob, phone, address, contact, contact_phone, notes)
            clients[name] = user
        for name, details in EXTRA_PROFILE.items():
            user = db.scalar(select(User).where(User.name == name, User.organization_id == company.id))
            if user:
                _profile(db, user, *details)
                clients[name] = user
        db.flush()

        # Medicines and five weeks of doses.
        for name, plans in MEDICINES.items():
            patient = clients.get(name)
            if patient is None:
                continue
            carers = list(db.scalars(select(User).join(CareLink, CareLink.caregiver_id == User.id).where(
                CareLink.patient_id == patient.id, CareLink.status == "active", User.signature_set_at.is_not(None))
                .order_by(User.name)))
            self_managed = name == "Ana Patient"
            for med_name, dosage, times in plans:
                if db.scalar(select(Medicine.id).where(Medicine.patient_id == patient.id, Medicine.name == med_name)):
                    continue
                med = Medicine(patient_id=patient.id, name=med_name, dosage=dosage, times=times, start_date=start,
                               created_at=now - timedelta(days=DAYS + 1), added_by=sue.id)
                db.add(med)
                db.flush()
                day = start
                while day <= today + timedelta(days=1):
                    for hhmm in times:
                        at = datetime.combine(day, time.fromisoformat(hhmm), tzinfo=tz).astimezone(UTC)
                        dose = Reminder(patient_id=patient.id, medicine_id=med.id, scheduled_at=at)
                        if at < now - timedelta(hours=1):
                            roll = rng.random()
                            carer = carers[(day.toordinal() + at.hour // 8) % len(carers)] if carers else None
                            if roll < 0.04:
                                pass  # missed: nobody confirmed it
                            elif roll < 0.07 and carer and not self_managed:
                                dose.skipped_at, dose.skipped_by = at + timedelta(minutes=10), carer.id
                                dose.skip_reason = rng.choice(["Refused: felt sick", "Refused: asleep and did not "
                                                               "want to be woken", "Refused: no reason given"])
                            else:
                                dose.acknowledged_at = at + timedelta(minutes=rng.randint(0, 30))
                                if not self_managed or (carer and roll > 0.9):
                                    dose.given_by = carer.id if carer else None
                        db.add(dose)
                    day += timedelta(days=1)

        # A daily care plan for the new clients, marked by whoever was on shift.
        for name, *_ in CLIENTS:
            patient = clients[name]
            if db.scalar(select(CareTask.id).where(CareTask.patient_id == patient.id).limit(1)):
                continue
            carers = list(db.scalars(select(User).join(CareLink, CareLink.caregiver_id == User.id).where(
                CareLink.patient_id == patient.id, CareLink.status == "active").order_by(User.name)))
            for title, at, instructions in TASKS:
                task = CareTask(patient_id=patient.id, title=title, time_of_day=at, days=[1, 2, 3, 4, 5, 6, 7],
                                instructions=instructions, start_date=start, grace_minutes=60, created_by=sue.id,
                                created_at=now - timedelta(days=DAYS + 1))
                db.add(task)
                db.flush()
                for back in range(DAYS, 0, -1):
                    day = today - timedelta(days=back)
                    roll = rng.random()
                    if roll < 0.04:
                        continue  # nobody marked it
                    who = carers[(day.toordinal() + (at.hour if at else 12) // 8) % len(carers)]
                    due = datetime.combine(day, at or time(12), tzinfo=tz).astimezone(UTC)
                    if roll < 0.08:
                        db.add(TaskCompletion(patient_id=patient.id, task_id=task.id, day=day, status="skipped",
                                              reason=rng.choice(["Client refused", "Client asleep", "Family visiting"]),
                                              done_by=who.id, done_at=due + timedelta(minutes=10)))
                    else:
                        late = roll > 0.92 and at is not None
                        db.add(TaskCompletion(patient_id=patient.id, task_id=task.id, day=day, status="done",
                                              done_by=who.id, done_at=due + timedelta(
                                                  minutes=rng.randint(70, 120) if late else rng.randint(-10, 40))))

        # A shift note for every shift, for the new clients.
        shifts = [(time(7), time(15)), (time(15), time(23)), (time(23), time(7))]
        for name, *_ in CLIENTS:
            patient = clients[name]
            if db.scalar(select(ShiftNote.id).where(ShiftNote.patient_id == patient.id).limit(1)):
                continue
            carers = list(db.scalars(select(User).join(CareLink, CareLink.caregiver_id == User.id).where(
                CareLink.patient_id == patient.id, CareLink.status == "active").order_by(User.name)))
            day = start
            while day <= today:
                for k, (begin, end) in enumerate(shifts):
                    end_at = datetime.combine(day + timedelta(days=1) if end <= begin else day, end, tzinfo=tz)
                    if end_at.astimezone(UTC) > now:
                        continue
                    who = carers[(day.toordinal() + k) % len(carers)]
                    text = rng.choice(NOTES[begin.strftime("%H:%M")])
                    lowered = text.lower()
                    mood = ("restless" if "restless" in lowered else "asleep" if begin == time(23) and "slept" in lowered
                            else "settled")
                    db.add(ShiftNote(patient_id=patient.id, day=day, shift_start=begin, shift_end=end, mood=mood,
                                     text=text, written_by=who.id, signed_initials=who.initials,
                                     signed_signature=who.signature,
                                     written_at=(end_at - timedelta(minutes=rng.randint(5, 25))).astimezone(UTC)))
                day += timedelta(days=1)
        db.flush()
        _up_to_today(db, rng, tz, now, today)
        db.commit()
    print("More demo data loaded and brought up to today: six clients with medicines and five weeks of doses, "
          "care plans and shift notes, and profile details. New clients' password: demo1234. "
          "Run it again on another day to bring the demo up to date.")


if __name__ == "__main__":
    seed_more_demo()
