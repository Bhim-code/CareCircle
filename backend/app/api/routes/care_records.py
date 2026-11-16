"""Signed care records: signatures, doses given by caregivers, and shift notes.

App (and the admin panel):
  GET  /me/signature                         my initials and signature (and whether they are locked)
  PUT  /me/signature                         set them, once
  POST /reminders/{id}/give                  a caregiver gave the dose (medicines.give)
  POST /reminders/{id}/refuse                the patient refused it; the caregiver says why
  GET  /patients/{id}/shift-notes/handover   shifts, the shift now, and the last note
  GET  /patients/{id}/shift-notes?from=&to=  notes for a period
  POST /patients/{id}/shift-notes            write and sign a note for a shift (shiftnotes.write)
Admin panel:
  GET   /admin/patients/{id}/shift-notes?month=   notes and missing shifts in a month
  PATCH /admin/shift-notes/{id}                   correct a note, with a reason (shiftnotes.correct)
  PUT   /admin/users/{id}/signature               change someone's initials and signature
  GET   /admin/patients/{id}/exports/{report}?period=&format=
        report: medication | tasks | shift-notes; period: YYYY-MM or YYYY; format: pdf | csv
"""

import uuid
from datetime import date, timedelta
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, current_user
from app.api.routes.admin import _in_scope, _patient, need
from app.api.routes.medicines import _EARLY_CONFIRM
from app.core.errors import ApiError
from app.core.security import utcnow
from app.db.models import Reminder, ShiftNote, User
from app.db.session import get_db
from app.schemas.care_records import (
    HandoverOut,
    MissingShiftOut,
    RefuseIn,
    ShiftNoteCorrectIn,
    ShiftNoteIn,
    ShiftNoteOut,
    ShiftNotesPageOut,
    ShiftOut,
    SignatureIn,
    SignatureOut,
)
from app.schemas.common import PersonOut
from app.services import access, exports, notifications, signatures
from app.services import shift_notes as sn
from app.services.permissions import RUNS_SUPERVISORS, has_permission, record_change

router = APIRouter(tags=["care records"])
admin_router = APIRouter(prefix="/admin", tags=["care records (admin panel)"])

STAFF = ("supervisor", "manager", "admin")


# --- helpers -------------------------------------------------------------------------

def _require(db: Session, me: CurrentUser, code: str) -> None:
    if not has_permission(db, me.user, code):
        raise ApiError(403, "You do not have permission to do this.", code="missing_permission")


def _care_for(db: Session, me: CurrentUser, patient_id: uuid.UUID) -> User:
    """A patient the person looks after: a linked caregiver, or staff of the patient's company.
    Anyone else (the patient included): 404."""
    patient = db.get(User, patient_id)
    if patient is None or patient.role != "patient":
        raise ApiError(404)
    if me.role in STAFF:
        ok = _in_scope(me, patient)
    else:
        ok = me.role == "caregiver" and access.caregiver_is_linked(db, me.id, patient.id)
    if not ok:
        raise ApiError(404)
    return patient


def _shift_out(shift: sn.Shift) -> ShiftOut:
    return ShiftOut(start=shift.start.strftime("%H:%M"), end=shift.end.strftime("%H:%M"), label=shift.label)


def _notes_out(db: Session, notes: list[ShiftNote], tz: ZoneInfo) -> list[ShiftNoteOut]:
    ids = {n.written_by for n in notes} | {n.corrected_by for n in notes if n.corrected_by}
    people = {u.id: u for u in db.scalars(select(User).where(User.id.in_(ids)))} if ids else {}
    return [ShiftNoteOut(
        id=n.id, patient_id=n.patient_id, day=n.day, shift=_shift_out(sn.Shift(n.shift_start, n.shift_end)),
        mood=n.mood, text=n.text, written_at=n.written_at, written_by=PersonOut.model_validate(people[n.written_by]),
        initials=n.signed_initials, signature=n.signed_signature, late=sn.is_late(n, tz),
        corrected_at=n.corrected_at, correction_reason=n.correction_reason, original_text=n.original_text,
        corrected_by=PersonOut.model_validate(people[n.corrected_by]) if n.corrected_by else None)
        for n in notes]


# --- signatures ----------------------------------------------------------------------

def _signature_out(db: Session, person: User) -> SignatureOut:
    return SignatureOut(initials=signatures.initials_of(db, [person])[person.id], signature=person.signature,
                        locked=person.signature_set_at is not None, set_at=person.signature_set_at)


@router.get("/me/signature", response_model=SignatureOut)
def my_signature(me: CurrentUser = Depends(current_user), db: Session = Depends(get_db)) -> SignatureOut:
    """Before it is set, `initials` is the suggestion (from your first and last name, unique in
    your company) and `signature` is null."""
    return _signature_out(db, me.user)


@router.put("/me/signature", response_model=SignatureOut)
def set_my_signature(body: SignatureIn, me: CurrentUser = Depends(current_user),
                     db: Session = Depends(get_db)) -> SignatureOut:
    """Once only (409 signature_locked after that). 409 initials_taken if someone in your
    company already uses those initials (the error suggests others)."""
    signatures.set_own(db, me.user, body.initials, body.signature)
    record_change(db, me.id, me.id, "signature.set", None,
                  {"initials": me.user.initials, "signature": me.user.signature})
    db.commit()
    return _signature_out(db, me.user)


@admin_router.put("/users/{user_id}/signature", response_model=SignatureOut)
def change_signature(user_id: uuid.UUID, body: SignatureIn, me: CurrentUser = Depends(need("shiftnotes.correct")),
                     db: Session = Depends(get_db)) -> SignatureOut:
    """A supervisor changes a person's initials and signature (a manager for supervisors).
    Records already signed keep the old signature."""
    person = db.get(User, user_id)
    if person is None or not _in_scope(me, person):
        raise ApiError(404)
    if person.id == me.id:
        raise ApiError(403, "You cannot change your own signature. Ask your manager.", code="not_self")
    if person.role in ("manager", "admin") and me.role != "admin":
        raise ApiError(403, "Only the platform owner can change a manager's signature.", code="not_allowed")
    if person.role == "supervisor" and me.role not in RUNS_SUPERVISORS:
        raise ApiError(403, "Only a manager can change a supervisor's signature.", code="not_allowed")
    before = signatures.set_by_leader(db, person, body.initials, body.signature)
    after = {"initials": person.initials, "signature": person.signature}
    record_change(db, person.id, me.id, "signature.changed", before, after)
    pushes = notifications.add(db, [person], "signature.changed", "Your signature was changed",
                               f"{me.user.name} changed your initials to {person.initials} and your signature "
                               f"to “{person.signature}”. New records will be signed this way.",
                               me.user, person)
    db.commit()
    notifications.send_pushes(db, pushes)
    return _signature_out(db, person)


# --- doses given by caregivers --------------------------------------------------------

def _dose(db: Session, me: CurrentUser, reminder_id: uuid.UUID) -> Reminder:
    _require(db, me, "medicines.give")
    reminder = db.scalar(select(Reminder).where(Reminder.id == reminder_id).with_for_update())
    if reminder is None:
        raise ApiError(404)
    _care_for(db, me, reminder.patient_id)
    signatures.require_signed(me.user)
    if reminder.scheduled_at - utcnow() > _EARLY_CONFIRM:
        raise ApiError(422, "This dose is not due yet.", code="not_due",
                       fields={"scheduledAt": "You can record it up to 60 minutes early."})
    return reminder


@router.post("/reminders/{reminder_id}/give", status_code=204)
def give_dose(reminder_id: uuid.UUID, me: CurrentUser = Depends(current_user),
              db: Session = Depends(get_db)) -> Response:
    """The caregiver gave this dose. It counts as taken, signed with their initials on the
    medicine sheet. Doing it again is harmless; a dose the patient refused can still be given."""
    reminder = _dose(db, me, reminder_id)
    if reminder.acknowledged_at is None:
        reminder.acknowledged_at = utcnow()
        reminder.given_by = me.id
        reminder.skipped_at = reminder.skipped_by = reminder.skip_reason = None
        access.log_access(db, me.user, reminder.patient_id, "dose.given")
        db.commit()
    return Response(status_code=204)


@router.post("/reminders/{reminder_id}/refuse", status_code=204)
def refuse_dose(reminder_id: uuid.UUID, body: RefuseIn, me: CurrentUser = Depends(current_user),
                db: Session = Depends(get_db)) -> Response:
    """The patient refused this dose. Never counted as missed; shown as R on the medicine
    sheet with the caregiver's initials and the reason. 409 if it was already taken."""
    reminder = _dose(db, me, reminder_id)
    if reminder.acknowledged_at is not None:
        raise ApiError(409, "This dose is already marked as taken.", code="already_taken")
    reminder.skipped_at = utcnow()
    reminder.skipped_by = me.id
    reminder.skip_reason = f"Refused: {body.reason}"
    access.log_access(db, me.user, reminder.patient_id, "dose.refused")
    db.commit()
    return Response(status_code=204)


# --- shift notes ---------------------------------------------------------------------

@router.get("/patients/{patient_id}/shift-notes/handover", response_model=HandoverOut)
def handover(patient_id: uuid.UUID, me: CurrentUser = Depends(current_user),
             db: Session = Depends(get_db)) -> HandoverOut:
    """Show this when a caregiver starts a shift: the last note tells them how the client has been."""
    patient = _care_for(db, me, patient_id)
    tz = ZoneInfo(patient.timezone)
    day, shift = sn.current(db, patient)
    last = db.scalar(select(ShiftNote).where(ShiftNote.patient_id == patient.id)
                     .order_by(ShiftNote.day.desc(), ShiftNote.shift_start.desc(), ShiftNote.written_at.desc())
                     .limit(1))
    this_shift = list(db.scalars(select(ShiftNote).where(
        ShiftNote.patient_id == patient.id, ShiftNote.day == day, ShiftNote.shift_start == shift.start)
        .order_by(ShiftNote.written_at)))
    access.log_access(db, me.user, patient.id, "shiftnotes.list")
    db.commit()
    return HandoverOut(shifts=[_shift_out(s) for s in sn.shifts_of(db, patient)], current_day=day,
                       current_shift=_shift_out(shift), last_note=_notes_out(db, [last], tz)[0] if last else None,
                       this_shift=_notes_out(db, this_shift, tz))


@router.get("/patients/{patient_id}/shift-notes", response_model=list[ShiftNoteOut])
def list_notes(patient_id: uuid.UUID, from_date: Annotated[date | None, Query(alias="from")] = None,
               to_date: Annotated[date | None, Query(alias="to")] = None,
               me: CurrentUser = Depends(current_user), db: Session = Depends(get_db)) -> list[ShiftNoteOut]:
    """Default: the last 7 days. At most 93 days at a time."""
    patient = _care_for(db, me, patient_id)
    last = to_date or utcnow().astimezone(ZoneInfo(patient.timezone)).date()
    first = from_date or last - timedelta(days=6)
    if first > last or (last - first).days > 92:
        raise ApiError(422, fields={"from": "Pick up to 93 days, from before to."})
    access.log_access(db, me.user, patient.id, "shiftnotes.list")
    db.commit()
    return _notes_out(db, sn.notes_between(db, patient.id, first, last), ZoneInfo(patient.timezone))


@router.post("/patients/{patient_id}/shift-notes", response_model=ShiftNoteOut, status_code=201)
def write_note(patient_id: uuid.UUID, body: ShiftNoteIn, me: CurrentUser = Depends(current_user),
               db: Session = Depends(get_db)) -> ShiftNoteOut:
    """Write and sign a note for a shift. The time it was written is saved by the server.
    409 signature_needed if you have not set your signature yet."""
    _require(db, me, "shiftnotes.write")
    patient = _care_for(db, me, patient_id)
    signatures.require_signed(me.user)
    shift = sn.find_shift(db, patient, body.shift_start)
    day = body.day or sn.latest_start_day(patient, shift)
    sn.check_can_write(patient, day, shift)
    note = ShiftNote(patient_id=patient.id, day=day, shift_start=shift.start, shift_end=shift.end, mood=body.mood,
                     text=body.text, written_by=me.id, signed_initials=me.user.initials,
                     signed_signature=me.user.signature)
    db.add(note)
    access.log_access(db, me.user, patient.id, "shiftnotes.write")
    db.commit()
    db.refresh(note)
    return _notes_out(db, [note], ZoneInfo(patient.timezone))[0]


def _month(value: str) -> tuple[date, date]:
    try:
        first = date.fromisoformat(value + "-01")
    except ValueError:
        raise ApiError(422, fields={"month": "Use YYYY-MM."}) from None
    nxt = date(first.year + (first.month == 12), first.month % 12 + 1, 1)
    return first, nxt - timedelta(days=1)


@admin_router.get("/patients/{patient_id}/shift-notes", response_model=ShiftNotesPageOut)
def admin_notes(patient_id: uuid.UUID, month: Annotated[str, Query(pattern=r"^\d{4}-\d{2}$")],
                me: CurrentUser = Depends(need("records.view")), db: Session = Depends(get_db)) -> ShiftNotesPageOut:
    """A month of shift notes, and the shifts that ended with no note."""
    patient = _patient(db, patient_id, me, "shiftnotes.list")
    first, last = _month(month)
    notes = sn.notes_between(db, patient.id, first, last)
    missing = sn.missing_shifts(db, patient, first, last, notes)
    return ShiftNotesPageOut(notes=_notes_out(db, notes, ZoneInfo(patient.timezone)),
                             missing=[MissingShiftOut(day=d, shift=_shift_out(s)) for d, s in missing])


@admin_router.patch("/shift-notes/{note_id}", response_model=ShiftNoteOut)
def correct_note(note_id: uuid.UUID, body: ShiftNoteCorrectIn, me: CurrentUser = Depends(need("shiftnotes.correct")),
                 db: Session = Depends(get_db)) -> ShiftNoteOut:
    """Correct a note. The caregiver's own words and the reason are kept, and shown on exports.
    The caregiver is told."""
    note = db.get(ShiftNote, note_id)
    if note is None:
        raise ApiError(404)
    patient = _patient(db, note.patient_id, me, "shiftnotes.correct")
    if body.text == note.text:
        raise ApiError(422, fields={"text": "Change the text, or cancel."})
    if note.original_text is None:
        note.original_text = note.text
    note.text = body.text
    note.correction_reason = body.reason
    note.corrected_by = me.id
    note.corrected_at = utcnow()
    author = db.get(User, note.written_by)
    pushes = notifications.add(db, [author], "shiftnote.corrected", "Your shift note was corrected",
                               f"{me.user.name} corrected your note about {patient.name} "
                               f"({note.day:%d %b}). Reason: {body.reason}", me.user, patient)
    db.commit()
    notifications.send_pushes(db, pushes)
    db.refresh(note)
    return _notes_out(db, [note], ZoneInfo(patient.timezone))[0]


# --- exports -------------------------------------------------------------------------

@admin_router.get("/patients/{patient_id}/exports/{report}",
                  responses={200: {"content": {"application/pdf": {}, "text/csv": {}}}})
def export(patient_id: uuid.UUID, report: Literal["medication", "tasks", "shift-notes"],
           period: Annotated[str, Query(pattern=r"^\d{4}(-\d{2})?$")],
           format: Literal["pdf", "csv"] = "pdf",  # noqa: A002 - the query name supervisors see
           me: CurrentUser = Depends(need("records.export")), db: Session = Depends(get_db)) -> Response:
    """A month (YYYY-MM) or a year (YYYY) of a client's medicines, care tasks or shift notes.
    Medicines for a month is the medication administration record; for a year, a summary."""
    which = exports.parse_period(period)
    patient = _patient(db, patient_id, me, f"export.{report}")
    content, media, filename = exports.export(db, report, patient, which, me.user, format)
    return Response(content, media_type=media,
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})
