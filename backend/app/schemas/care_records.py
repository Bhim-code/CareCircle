import uuid
from datetime import date
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.schemas.base import CamelModel
from app.schemas.common import PersonOut, UtcDateTime

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Clock = Annotated[str, Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]
Mood = Literal["settled", "restless", "upset", "asleep"]


class SignatureOut(CamelModel):
    # Saved initials, or the ones the person would get (unique in their company).
    initials: str
    # Saved signature, or null if not set yet (the app asks for it before the first record).
    signature: str | None
    # True once set: only a supervisor or manager can change it.
    locked: bool
    set_at: UtcDateTime | None = None


class SignatureIn(CamelModel):
    initials: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4)]
    signature: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=60)]


class RefuseIn(CamelModel):
    """The patient refused the dose: what they said or why."""
    reason: Reason


class ShiftOut(CamelModel):
    start: str
    end: str
    # "7 am to 3 pm"
    label: str


class ShiftNoteIn(CamelModel):
    # The shift's start time, one of the company's shifts. The day defaults to the shift
    # happening now (a night shift belongs to the day it started).
    shift_start: Clock
    day: date | None = None
    text: Text
    mood: Mood | None = None


class ShiftNoteOut(CamelModel):
    id: uuid.UUID
    patient_id: uuid.UUID
    day: date
    shift: ShiftOut
    mood: str | None
    text: str
    written_at: UtcDateTime
    written_by: PersonOut
    # As signed (a later change of signature does not rewrite old notes).
    initials: str
    signature: str
    # Written more than 2 hours after the shift ended.
    late: bool
    corrected_at: UtcDateTime | None = None
    corrected_by: PersonOut | None = None
    correction_reason: str | None = None
    # The caregiver's own words, if a supervisor corrected the note.
    original_text: str | None = None


class HandoverOut(CamelModel):
    """For the start of a shift: the company's shifts, the one happening now, and the last
    note written, so the next caregiver knows how the client has been."""
    shifts: list[ShiftOut]
    current_day: date
    current_shift: ShiftOut
    last_note: ShiftNoteOut | None
    # Notes already written for the current shift (two caregivers may share a shift).
    this_shift: list[ShiftNoteOut]


class MissingShiftOut(CamelModel):
    day: date
    shift: ShiftOut


class ShiftNotesPageOut(CamelModel):
    notes: list[ShiftNoteOut]
    # Shifts in the period that ended with no note.
    missing: list[MissingShiftOut]


class ShiftNoteCorrectIn(CamelModel):
    text: Text
    reason: Reason
