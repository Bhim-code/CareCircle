"""Issue 5: medicines and reminders.

Medicines are managed by the care team, never by the patient: linked caregivers in the app
and supervisors in the admin panel (permission medicines.manage). Patients see their
medicines and confirm or skip doses.
"""

import uuid
from datetime import date, timedelta
from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, patient_only, patient_or_caregiver
from app.api.routes.admin import _in_scope, need
from app.core.errors import ApiError
from app.core.security import utcnow
from app.db.models import Medicine, Reminder, User
from app.db.session import get_db
from app.schemas.common import PersonOut
from app.schemas.medicines import (
    MedicineAppIn,
    MedicineChangeIn,
    MedicineIn,
    MedicineOut,
    ReminderOut,
)
from app.services import access
from app.services.permissions import has_permission
from app.services.reminders import generate_for_patient, local_day_bounds, local_today
from app.services.stats import missed_after, missed_after_for, reminder_status

router = APIRouter(tags=["medicines and reminders"])
admin_router = APIRouter(prefix="/admin", tags=["admin: medicines"])

# How far ahead GET /reminders will fill in a day on demand.
_MAX_DAYS_AHEAD = 14
# A dose can be confirmed from this long before its time.
_EARLY_CONFIRM = timedelta(minutes=60)


# --- shared --------------------------------------------------------------------------

def medicines_out(db: Session, medicines: list[Medicine]) -> list[MedicineOut]:
    adders = {u.id: u for u in db.scalars(select(User).where(
        User.id.in_({m.added_by for m in medicines if m.added_by})))}
    out = []
    for m in medicines:
        adder = adders.get(m.added_by)
        out.append(MedicineOut(
            id=m.id, patient_id=m.patient_id, name=m.name, dosage=m.dosage, times=m.times,
            start_date=m.start_date, end_date=m.end_date, stopped_at=m.stopped_at,
            added_by=PersonOut(id=adder.id, name=adder.name, role=adder.role) if adder else None))
    return out


def medicine_add(db: Session, actor: User, patient: User, body: MedicineIn) -> Medicine:
    """Adds the medicine and creates today's and tomorrow's reminders straight away."""
    medicine = Medicine(patient_id=patient.id, name=body.name, dosage=body.dosage or None,
                        times=body.times, start_date=body.start_date, end_date=body.end_date,
                        added_by=actor.id)
    db.add(medicine)
    db.flush()
    db.refresh(medicine)  # load created_at from the database
    today = local_today(ZoneInfo(patient.timezone))
    generate_for_patient(db, patient, [today, today + timedelta(days=1)], medicine.id)
    access.log_access(db, actor, patient.id, "medicine.add")
    return medicine


def medicine_stop(db: Session, actor: User, medicine: Medicine) -> None:
    """Stop from now on. Taken, skipped and missed doses stay as history. Open doses that
    are still to come, or due right now (inside the company's missed-dose window), are
    removed: they no longer need to be taken, and a due one would otherwise stay on the
    phone as the next reminder until the window ends. Stopping twice is harmless."""
    now = utcnow()
    if medicine.stopped_at is None:
        medicine.stopped_at = now
        access.log_access(db, actor, medicine.patient_id, "medicine.stop")
    window = missed_after_for(db, [medicine.patient_id]).get(medicine.patient_id, missed_after())
    db.execute(delete(Reminder).where(Reminder.medicine_id == medicine.id,
                                      Reminder.scheduled_at > now - window,
                                      Reminder.acknowledged_at.is_(None),
                                      Reminder.skipped_at.is_(None)))


def medicine_change(db: Session, actor: User, medicine: Medicine, body: MedicineChangeIn) -> None:
    medicine.dosage = body.dosage or None
    access.log_access(db, actor, medicine.patient_id, "medicine.change")


# --- app -----------------------------------------------------------------------------

def _require_manage(db: Session, me: CurrentUser) -> None:
    if not has_permission(db, me.user, "medicines.manage"):
        message = ("Medicines are added and stopped by your caregiver or supervisor."
                   if me.role == "patient" else "You do not have permission to manage medicines.")
        raise ApiError(403, message, code="missing_permission")


def _target_patient(db: Session, me: CurrentUser, requested: uuid.UUID | None) -> User:
    linked = access.linked_patient_ids(db, me.id)
    target = requested or (linked[0] if len(linked) == 1 else None)
    if target is None:
        raise ApiError(422, fields={"patientId": "Choose which linked patient this is for."})
    if target not in linked:
        raise ApiError(404)
    return db.get(User, target)


def _medicine_for_app(db: Session, me: CurrentUser, medicine_id: uuid.UUID) -> Medicine:
    medicine = db.scalar(select(Medicine).where(Medicine.id == medicine_id).with_for_update())
    if medicine is None or medicine.patient_id not in access.linked_patient_ids(db, me.id):
        raise ApiError(404)
    return medicine


@router.get("/medicines", response_model=list[MedicineOut])
def list_medicines(
    patient_id: Annotated[uuid.UUID | None, Query(alias="patientId", description=(
        "Caregivers: one linked patient. Left out: every linked patient."))] = None,
    me: CurrentUser = Depends(patient_or_caregiver), db: Session = Depends(get_db),
) -> list[MedicineOut]:
    """A patient's own medicines; a caregiver's linked patients' (all, or one)."""
    readable = access.readable_patient_ids(db, me.user)
    if patient_id is not None:
        if patient_id not in readable:
            raise ApiError(404)
        readable = [patient_id]
    medicines = list(db.scalars(select(Medicine).where(Medicine.patient_id.in_(readable))
                                .order_by(Medicine.created_at))) if readable else []
    if me.role == "caregiver":
        for pid in readable:
            access.log_access(db, me.user, pid, "medicines.list")
        db.commit()
    return medicines_out(db, medicines)


@router.post("/medicines", response_model=MedicineOut, status_code=201)
def add_medicine(body: MedicineAppIn, me: CurrentUser = Depends(patient_or_caregiver),
                 db: Session = Depends(get_db)) -> MedicineOut:
    """A linked caregiver adds a medicine for a patient (patients cannot: 403)."""
    _require_manage(db, me)
    patient = _target_patient(db, me, body.patient_id)
    medicine = medicine_add(db, me.user, patient, body)
    db.commit()
    return medicines_out(db, [medicine])[0]


@router.patch("/medicines/{medicine_id}", response_model=MedicineOut)
def change_medicine(medicine_id: uuid.UUID, body: MedicineChangeIn,
                    me: CurrentUser = Depends(patient_or_caregiver),
                    db: Session = Depends(get_db)) -> MedicineOut:
    """Change the dosage text (linked caregivers)."""
    _require_manage(db, me)
    medicine = _medicine_for_app(db, me, medicine_id)
    medicine_change(db, me.user, medicine, body)
    db.commit()
    return medicines_out(db, [medicine])[0]


@router.delete("/medicines/{medicine_id}", status_code=204)
def stop_medicine(medicine_id: uuid.UUID, me: CurrentUser = Depends(patient_or_caregiver),
                  db: Session = Depends(get_db)) -> Response:
    """Stop a medicine from now on (linked caregivers)."""
    _require_manage(db, me)
    medicine = _medicine_for_app(db, me, medicine_id)
    medicine_stop(db, me.user, medicine)
    db.commit()
    return Response(status_code=204)


# --- admin panel ---------------------------------------------------------------------

def _patient_in_scope(db: Session, me: CurrentUser, patient_id: uuid.UUID) -> User:
    patient = db.get(User, patient_id)
    if patient is None or patient.role != "patient" or not _in_scope(me, patient):
        raise ApiError(404)
    return patient


def _medicine_in_scope(db: Session, me: CurrentUser, medicine_id: uuid.UUID) -> Medicine:
    medicine = db.scalar(select(Medicine).where(Medicine.id == medicine_id).with_for_update())
    if medicine is None:
        raise ApiError(404)
    _patient_in_scope(db, me, medicine.patient_id)
    return medicine


@admin_router.get("/patients/{patient_id}/medicines", response_model=list[MedicineOut])
def admin_medicines(patient_id: uuid.UUID, me: CurrentUser = Depends(need("records.view")),
                    db: Session = Depends(get_db)) -> list[MedicineOut]:
    patient = _patient_in_scope(db, me, patient_id)
    access.log_access(db, me.user, patient.id, "medicines.list")
    db.commit()
    return medicines_out(db, list(db.scalars(select(Medicine).where(Medicine.patient_id == patient.id)
                                            .order_by(Medicine.stopped_at.is_not(None),
                                                      Medicine.created_at))))


@admin_router.post("/patients/{patient_id}/medicines", response_model=MedicineOut, status_code=201)
def admin_add_medicine(patient_id: uuid.UUID, body: MedicineIn,
                       me: CurrentUser = Depends(need("medicines.manage")),
                       db: Session = Depends(get_db)) -> MedicineOut:
    patient = _patient_in_scope(db, me, patient_id)
    medicine = medicine_add(db, me.user, patient, body)
    db.commit()
    return medicines_out(db, [medicine])[0]


@admin_router.patch("/medicines/{medicine_id}", response_model=MedicineOut)
def admin_change_medicine(medicine_id: uuid.UUID, body: MedicineChangeIn,
                          me: CurrentUser = Depends(need("medicines.manage")),
                          db: Session = Depends(get_db)) -> MedicineOut:
    medicine = _medicine_in_scope(db, me, medicine_id)
    medicine_change(db, me.user, medicine, body)
    db.commit()
    return medicines_out(db, [medicine])[0]


@admin_router.delete("/medicines/{medicine_id}", status_code=204)
def admin_stop_medicine(medicine_id: uuid.UUID, me: CurrentUser = Depends(need("medicines.manage")),
                        db: Session = Depends(get_db)) -> Response:
    medicine = _medicine_in_scope(db, me, medicine_id)
    medicine_stop(db, me.user, medicine)
    db.commit()
    return Response(status_code=204)


# --- reminders -----------------------------------------------------------------------

@router.get("/reminders", response_model=list[ReminderOut])
def reminders_for_day(
    day: date,
    timezone: Annotated[str | None, Query(max_length=64, description=(
        "Optional: the phone's time zone, e.g. America/St_Johns. Defaults to the patient's."))] = None,
    patient_id: Annotated[uuid.UUID | None, Query(alias="patientId", description=(
        "Caregivers: one linked patient. Left out: every linked patient."))] = None,
    me: CurrentUser = Depends(patient_or_caregiver),
    db: Session = Depends(get_db),
) -> list[ReminderOut]:
    """A patient's reminders for one local day, earliest first. A patient gets their own;
    a caregiver gets their linked patients' (all, or one with ?patientId=)."""
    if timezone is not None:
        try:
            ZoneInfo(timezone)
        except (ZoneInfoNotFoundError, ValueError):
            raise ApiError(422, fields={"timezone": "Unknown time zone."}) from None

    readable = access.readable_patient_ids(db, me.user)
    if patient_id is not None:
        if patient_id not in readable:
            raise ApiError(404)
        readable = [patient_id]
    patients = list(db.scalars(select(User).where(User.id.in_(readable)))) if readable else []

    out: list[ReminderOut] = []
    now = utcnow()
    windows = missed_after_for(db, [p.id for p in patients])
    for patient in patients:
        tz = ZoneInfo(timezone or patient.timezone)
        if day <= local_today(tz) + timedelta(days=_MAX_DAYS_AHEAD):
            if generate_for_patient(db, patient, [day - timedelta(days=1), day, day + timedelta(days=1)]):
                db.flush()
        start, end = local_day_bounds(day, tz)
        rows = db.execute(
            select(Reminder, Medicine.name, Medicine.dosage)
            .join(Medicine, Medicine.id == Reminder.medicine_id)
            .where(Reminder.patient_id == patient.id, Reminder.scheduled_at >= start,
                   Reminder.scheduled_at < end)
        )
        out += [ReminderOut(id=r.id, medicine_name=name, dosage=dosage, scheduled_at=r.scheduled_at,
                            acknowledged=r.acknowledged_at is not None, skipped=r.skipped_at is not None,
                            status=reminder_status(r.scheduled_at, r.acknowledged_at, now, r.skipped_at,
                                                  windows.get(patient.id)),
                            patient_id=patient.id, patient_name=patient.name)
                for r, name, dosage in rows]
        if me.role == "caregiver":
            access.log_access(db, me.user, patient.id, "reminders.list")
    db.commit()
    out.sort(key=lambda r: (r.scheduled_at, r.patient_name, r.medicine_name))
    return out


def _own_reminder(db: Session, me: CurrentUser, reminder_id: uuid.UUID) -> Reminder:
    reminder = db.scalar(select(Reminder).where(Reminder.id == reminder_id,
                                                Reminder.patient_id == me.id).with_for_update())
    if reminder is None:
        raise ApiError(404)
    if reminder.scheduled_at - utcnow() > _EARLY_CONFIRM:
        raise ApiError(422, "This dose is not due yet.", code="not_due",
                       fields={"scheduledAt": "You can confirm or skip up to 60 minutes early."})
    return reminder


@router.post("/reminders/{reminder_id}/acknowledge", status_code=204)
def acknowledge(reminder_id: uuid.UUID, me: CurrentUser = Depends(patient_only),
                db: Session = Depends(get_db)) -> Response:
    """"I took it". Only the patient can do this, never the server. 404 if not theirs.

    Pressing it again is harmless: the first time is kept. Taking a dose that was skipped
    is allowed (the patient changed their mind) and clears the skip.
    """
    reminder = _own_reminder(db, me, reminder_id)
    if reminder.acknowledged_at is None:
        reminder.acknowledged_at = utcnow()
        reminder.skipped_at = None
        db.commit()
    return Response(status_code=204)


@router.post("/reminders/{reminder_id}/skip", status_code=204)
def skip(reminder_id: uuid.UUID, me: CurrentUser = Depends(patient_only),
         db: Session = Depends(get_db)) -> Response:
    """"Skip" on the alarm: the patient chose not to take this dose. Only the patient can do
    this. Skipped doses are never reported as missed and send no missed-dose alert.

    Skipping again is harmless (the first time is kept). A dose already taken cannot be
    skipped (409 already_taken).
    """
    reminder = _own_reminder(db, me, reminder_id)
    if reminder.acknowledged_at is not None:
        raise ApiError(409, "This dose is already marked as taken.", code="already_taken")
    if reminder.skipped_at is None:
        reminder.skipped_at = utcnow()
        db.commit()
    return Response(status_code=204)
