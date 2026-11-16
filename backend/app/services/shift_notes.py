"""Shift notes: one signed note per shift, every day, about how the client was.

Times are the client's local time. A company has its own shifts (by default 07:00-15:00,
15:00-23:00 and 23:00-07:00); a shift that ends at or before its start runs past midnight
and belongs to the day it started.

- A note can be written from the start of the shift, and up to 7 days later.
- A note written more than 2 hours after its shift ended is marked late on exports.
- A shift that has ended without a note shows as missing on exports (from the day the
  client was added).
- The author cannot edit a note. A supervisor corrects it; the old text and the reason stay.
"""

import uuid
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.core.security import utcnow
from app.db.models import DEFAULT_SHIFTS, Organization, ShiftNote, User

LATE_AFTER = timedelta(hours=2)
WRITE_WINDOW = timedelta(days=7)


@dataclass(frozen=True)
class Shift:
    start: time
    end: time

    @property
    def label(self) -> str:
        return f"{_clock(self.start)} to {_clock(self.end)}"


def _clock(t: time) -> str:
    """07:00 -> '7 am', 15:30 -> '3:30 pm', 00:00 -> '12 am'."""
    hour = t.hour % 12 or 12
    suffix = "am" if t.hour < 12 else "pm"
    return f"{hour} {suffix}" if t.minute == 0 else f"{hour}:{t.minute:02d} {suffix}"


def _parse(value: str) -> time:
    return time.fromisoformat(value)


def shifts_of(db: Session, patient: User) -> list[Shift]:
    raw = DEFAULT_SHIFTS
    if patient.organization_id:
        org = db.get(Organization, patient.organization_id)
        raw = org.shifts or DEFAULT_SHIFTS
    return sorted((Shift(_parse(s["start"]), _parse(s["end"])) for s in raw), key=lambda s: s.start)


def bounds(day: date, shift: Shift, tz: ZoneInfo) -> tuple[datetime, datetime]:
    start = datetime.combine(day, shift.start, tzinfo=tz)
    end_day = day + timedelta(days=1) if shift.end <= shift.start else day
    return start, datetime.combine(end_day, shift.end, tzinfo=tz)


def current(db: Session, patient: User, now: datetime | None = None) -> tuple[date, Shift]:
    """The shift happening now (its start day, and the shift)."""
    now = now or utcnow()
    tz = ZoneInfo(patient.timezone)
    today = now.astimezone(tz).date()
    shifts = shifts_of(db, patient)
    for day in (today, today - timedelta(days=1)):
        for shift in shifts:
            start, end = bounds(day, shift, tz)
            if start <= now < end:
                return day, shift
    # The company's shifts leave a gap now: the one that started most recently.
    started = [(bounds(d, s, tz)[0], d, s) for d in (today, today - timedelta(days=1)) for s in shifts
               if bounds(d, s, tz)[0] <= now]
    _, day, shift = max(started, key=lambda x: x[0])
    return day, shift


def latest_start_day(patient: User, shift: Shift, now: datetime | None = None) -> date:
    """The day this shift last started (today's, or yesterday's if today's has not started)."""
    now = now or utcnow()
    tz = ZoneInfo(patient.timezone)
    today = now.astimezone(tz).date()
    return today if bounds(today, shift, tz)[0] <= now else today - timedelta(days=1)


def find_shift(db: Session, patient: User, start: str) -> Shift:
    try:
        wanted = _parse(start)
    except ValueError:
        raise ApiError(422, fields={"shiftStart": "Use HH:MM."}) from None
    for shift in shifts_of(db, patient):
        if shift.start == wanted:
            return shift
    raise ApiError(422, "That is not one of the company's shifts.", fields={"shiftStart": "Pick a shift."})


def check_can_write(patient: User, day: date, shift: Shift, now: datetime | None = None) -> None:
    now = now or utcnow()
    start, end = bounds(day, shift, ZoneInfo(patient.timezone))
    if now < start:
        raise ApiError(422, "This shift has not started yet.", code="shift_not_started")
    if now > end + WRITE_WINDOW:
        raise ApiError(422, "Notes can be written up to 7 days after the shift.", code="shift_too_old")


def is_late(note: ShiftNote, tz: ZoneInfo) -> bool:
    _, end = bounds(note.day, Shift(note.shift_start, note.shift_end), tz)
    return note.written_at > end + LATE_AFTER


def notes_between(db: Session, patient_id: uuid.UUID, first: date, last: date) -> list[ShiftNote]:
    return list(db.scalars(select(ShiftNote).where(
        ShiftNote.patient_id == patient_id, ShiftNote.day >= first, ShiftNote.day <= last)
        .order_by(ShiftNote.day, ShiftNote.shift_start, ShiftNote.written_at)))


def missing_shifts(db: Session, patient: User, first: date, last: date, notes: list[ShiftNote],
                   now: datetime | None = None) -> list[tuple[date, Shift]]:
    """Shifts in the period that have ended with no note (counted from when the client was added)."""
    now = now or utcnow()
    tz = ZoneInfo(patient.timezone)
    written = {(n.day, n.shift_start) for n in notes}
    out = []
    day = max(first, patient.created_at.astimezone(tz).date())
    while day <= last:
        for shift in shifts_of(db, patient):
            start, end = bounds(day, shift, tz)
            if end <= now and start >= patient.created_at and (day, shift.start) not in written:
                out.append((day, shift))
        day += timedelta(days=1)
    return out
