"""Background jobs (issue 13). Each takes `now` so tests can choose the time.

Safe to run twice at once or to re-run after a crash:
- reminder rows are unique per medicine and time;
- each alert is "claimed" by inserting a row whose unique key is
  (reminder, caregiver, channel) BEFORE it is sent, so it goes out once;
- a due notification is claimed by setting due_notified_at in one UPDATE.
"""

import logging
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import utcnow
from app.db.models import (
    AlertSent,
    CareTask,
    TaskAlert,
    TaskCompletion,
    AuthSession,
    CareLink,
    Organization,
    PasswordResetToken,
    PushToken,
    Reminder,
    User,
    UserPreferences,
)
from app.jobs import notify
from app.services import emails, notifications, photos
from app.services.reminders import generate_upcoming
from app.services import care_tasks as ct

logger = logging.getLogger("carecircle.jobs")

# Older misses are not alerted (for example after the job was off for a day).
ALERT_LOOKBACK = timedelta(hours=12)
# A "medicine due" push is only worth sending close to the time.
DUE_WINDOW = timedelta(minutes=15)


def generate_reminders(db: Session, now: datetime | None = None) -> int:
    return generate_upcoming(db, now)


def _claim(db: Session, reminder_id, recipient_id, channel: str) -> bool:
    result = db.execute(insert(AlertSent).values(reminder_id=reminder_id, recipient_id=recipient_id,
                                                 channel=channel)
                        .on_conflict_do_nothing(constraint="alerts_sent_once").returning(AlertSent.id))
    claimed = result.first() is not None
    db.commit()
    return claimed


def _release(db: Session, reminder_id, recipient_id, channel: str) -> None:
    """Sending failed: remove the claim so the next run tries again."""
    db.execute(delete(AlertSent).where(AlertSent.reminder_id == reminder_id,
                                       AlertSent.recipient_id == recipient_id,
                                       AlertSent.channel == channel))
    db.commit()


def _minutes(minutes):
    """SQL interval of a number of minutes (a column or an expression)."""
    return func.make_interval(0, 0, 0, 0, 0, minutes)



def _alert_leaders(people: list, role_of) -> list:
    """Who gets a company's escalated alerts: its supervisors; if it has none (e.g. a family
    group, run by its manager alone), its managers."""
    supervisors = [p for p in people if role_of(p) == "supervisor"]
    return supervisors or [p for p in people if role_of(p) == "manager"]


def _company_name(db: Session, company_id) -> str | None:
    """For "Sent by CareCircle for <company>" at the bottom of an email."""
    if company_id is None:
        return None
    company = db.get(Organization, company_id)
    return company.name if company else None


def send_missed_dose_alerts(db: Session, now: datetime | None = None) -> int:
    """A reminder still unconfirmed some minutes after its time (the company's setting,
    10 by default): tell the linked caregivers who asked for it, by email and/or phone.
    For patients in a company, the supervisors follow if it is still unconfirmed
    (see _alert_supervisors_of_missed_doses). Each alert is sent once."""
    now = now or utcnow()
    settings = get_settings()
    patient, caregiver = User.__table__.alias("patient"), User.__table__.alias("caregiver")
    after = func.coalesce(Organization.missed_dose_after_minutes, settings.missed_dose_after_minutes)
    rows = db.execute(
        select(Reminder.id, Reminder.scheduled_at, patient.c.name, patient.c.timezone,
               caregiver.c.id, caregiver.c.email, caregiver.c.name,
               UserPreferences.missed_dose_email, UserPreferences.missed_dose_call)
        .join(patient, patient.c.id == Reminder.patient_id)
        .outerjoin(Organization, Organization.id == patient.c.organization_id)
        .join(CareLink, (CareLink.patient_id == Reminder.patient_id) & (CareLink.status == "active"))
        .join(caregiver, caregiver.c.id == CareLink.caregiver_id)
        .outerjoin(UserPreferences, UserPreferences.user_id == caregiver.c.id)
        .where(Reminder.acknowledged_at.is_(None), Reminder.skipped_at.is_(None),
               Reminder.scheduled_at + _minutes(after) <= now,
               Reminder.scheduled_at > now - ALERT_LOOKBACK,
               patient.c.is_active.is_(True), caregiver.c.is_active.is_(True))
    ).all()

    sent = 0
    for (reminder_id, scheduled_at, patient_name, patient_tz, caregiver_id, caregiver_email,
         caregiver_name, wants_email, wants_call) in rows:
        local = scheduled_at.astimezone(ZoneInfo(patient_tz)).strftime("%H:%M")
        # Defaults when no preferences row exists: email on, call off.
        channels = [c for c, on in (("email", True if wants_email is None else wants_email),
                                    ("call", bool(wants_call))) if on]
        message = (f"{patient_name} has not confirmed the dose scheduled for {local} "
                   f"({patient_tz} time). You may want to check in with them.")
        for channel in channels:
            if not _claim(db, reminder_id, caregiver_id, channel):
                continue  # already sent
            try:
                ok = (notify.email(caregiver_email, emails.missed_dose_for_caregiver(
                          caregiver_name, patient_name, scheduled_at, patient_tz))
                      if channel == "email" else notify.phone_call(str(caregiver_id), message))
            except Exception:  # noqa: BLE001 - one failure must not stop the others
                ok = False
            if ok:
                sent += 1
            else:
                _release(db, reminder_id, caregiver_id, channel)
    sent += _alert_supervisors_of_missed_doses(db, now)
    if sent:
        logger.info("Missed-dose alerts sent: %d", sent)
    return sent


def _alert_supervisors_of_missed_doses(db: Session, now: datetime) -> int:
    """Patients in a company: if a dose is still unconfirmed some minutes after the caregivers
    were alerted (or there is no caregiver to alert), tell the company's supervisors so a
    person always finds out. Each supervisor once per dose and channel."""
    reminders = db.execute(
        select(Reminder.id, Reminder.scheduled_at, User.id, User.name, User.timezone,
               User.organization_id, Organization.missed_dose_after_minutes,
               Organization.missed_dose_escalate_after_minutes)
        .join(User, User.id == Reminder.patient_id)
        .join(Organization, Organization.id == User.organization_id)
        .where(Reminder.acknowledged_at.is_(None), Reminder.skipped_at.is_(None),
               Reminder.scheduled_at + _minutes(Organization.missed_dose_after_minutes) <= now,
               Reminder.scheduled_at > now - ALERT_LOOKBACK,
               User.is_active.is_(True), User.role == "patient",
               User.organization_id.is_not(None))
    ).all()
    if not reminders:
        return 0

    caregiver = User.__table__.alias("caregiver")
    patients_with_caregivers = set(db.scalars(
        select(CareLink.patient_id)
        .join(caregiver, caregiver.c.id == CareLink.caregiver_id)
        .where(CareLink.status == "active", caregiver.c.is_active.is_(True),
               CareLink.patient_id.in_({r[2] for r in reminders}))))
    supervisors_by_company: dict = {}
    sent = 0
    for (reminder_id, scheduled_at, patient_id, patient_name, patient_tz, company_id,
         after_minutes, escalate_minutes) in reminders:
        has_caregivers = patient_id in patients_with_caregivers
        if has_caregivers and now < scheduled_at + timedelta(minutes=after_minutes + escalate_minutes):
            continue  # caregivers were told; give them time to act first
        if company_id not in supervisors_by_company:
            rows = db.execute(
                select(User.id, User.email, User.name, UserPreferences.missed_dose_email,
                       UserPreferences.missed_dose_call, User.role)
                .outerjoin(UserPreferences, UserPreferences.user_id == User.id)
                .where(User.role.in_(("supervisor", "manager")), User.is_active.is_(True),
                       User.organization_id == company_id)).all()
            supervisors_by_company[company_id] = [r[:5] for r in _alert_leaders(rows, lambda r: r[5])]
        local = scheduled_at.astimezone(ZoneInfo(patient_tz)).strftime("%H:%M")
        why = ("Their caregivers were alerted and it is still not confirmed."
               if has_caregivers else "No caregiver is linked to them, so nobody else was told.")
        message = (f"{patient_name} has not confirmed the dose scheduled for {local} "
                   f"({patient_tz} time). {why} Please make sure someone checks on them.")
        for sup_id, sup_email, sup_name, wants_email, wants_call in supervisors_by_company[company_id]:
            # Always on the admin panel's bell as well, whatever their email and call choices.
            if _claim(db, reminder_id, sup_id, "panel"):
                notifications.missed_dose_for_supervisor(db, sup_id, patient_id, patient_name, message)
                db.commit()
            channels = [c for c, on in (("email", True if wants_email is None else wants_email),
                                        ("call", bool(wants_call))) if on]
            for channel in channels:
                if not _claim(db, reminder_id, sup_id, channel):
                    continue
                try:
                    ok = (notify.email(sup_email, emails.missed_dose_for_supervisor(
                              sup_name, patient_name, patient_id, scheduled_at, patient_tz, why,
                              _company_name(db, company_id)))
                          if channel == "email" else notify.phone_call(str(sup_id), message))
                except Exception:  # noqa: BLE001 - one failure must not stop the others
                    ok = False
                if ok:
                    sent += 1
                else:
                    _release(db, reminder_id, sup_id, channel)
    return sent


def send_due_notifications(db: Session, now: datetime | None = None) -> int:
    """Push "time for your medicine" to the patient when a dose becomes due."""
    now = now or utcnow()
    candidates = db.execute(
        select(Reminder.id, Reminder.patient_id, Reminder.scheduled_at, User.timezone)
        .join(User, User.id == Reminder.patient_id)
        .outerjoin(UserPreferences, UserPreferences.user_id == User.id)
        .where(Reminder.due_notified_at.is_(None), Reminder.acknowledged_at.is_(None),
               Reminder.skipped_at.is_(None),
               Reminder.scheduled_at <= now, Reminder.scheduled_at > now - DUE_WINDOW,
               User.is_active.is_(True),
               UserPreferences.reminder_notifications.is_not(False))
    ).all()
    sent = 0
    for reminder_id, patient_id, scheduled_at, tz in candidates:
        claimed = db.execute(update(Reminder).where(Reminder.id == reminder_id,
                                                    Reminder.due_notified_at.is_(None))
                             .values(due_notified_at=now).returning(Reminder.id)).first()
        db.commit()
        if not claimed:
            continue
        tokens = list(db.scalars(select(PushToken.token).where(PushToken.user_id == patient_id)))
        local = scheduled_at.astimezone(ZoneInfo(tz)).strftime("%H:%M")
        try:
            dead = notify.push(tokens, "CareCircle", f"It's time for your {local} medicine.")
        except Exception:  # noqa: BLE001
            db.execute(update(Reminder).where(Reminder.id == reminder_id).values(due_notified_at=None))
            db.commit()
            continue
        if dead:
            db.execute(delete(PushToken).where(PushToken.token.in_(dead)))
            db.commit()
        sent += 1 if tokens else 0
    return sent


def cleanup(db: Session, now: datetime | None = None) -> int:
    """Remove unused photo uploads and long-expired sign-in and reset tokens."""
    now = now or utcnow()
    removed = photos.cleanup(db)
    old = now - timedelta(days=30)
    removed += db.execute(delete(AuthSession).where(AuthSession.expires_at < old)).rowcount or 0
    removed += db.execute(delete(PasswordResetToken).where(PasswordResetToken.expires_at < old)).rowcount or 0
    db.commit()
    return removed


# --- missed care tasks -------------------------------------------------------------

TASK_ALERT_LOOKBACK = timedelta(hours=24)


def _claim_task_alert(db: Session, task_id, day, recipient_id, stage: str) -> bool:
    claimed = db.execute(insert(TaskAlert).values(task_id=task_id, day=day, recipient_id=recipient_id, stage=stage)
                         .on_conflict_do_nothing(constraint="task_alerts_once").returning(TaskAlert.id)).first()
    db.commit()
    return claimed is not None


def _release_task_alert(db: Session, task_id, day, recipient_id, stage: str) -> None:
    db.execute(delete(TaskAlert).where(TaskAlert.task_id == task_id, TaskAlert.day == day,
                                       TaskAlert.recipient_id == recipient_id, TaskAlert.stage == stage))
    db.commit()


def send_task_alerts(db: Session, now: datetime | None = None) -> int:
    """A care task with a time, not marked by its deadline (time + grace): email the client's
    linked caregivers. Still not marked TASK_ESCALATE_AFTER_MINUTES later: also email the
    company's supervisors and put it on their admin panel bell. Each alert once. "Any time" tasks are not alerted (they show as
    missed in the panel the next day). The message names no task, only the time."""

    now = now or utcnow()
    escalate = timedelta(minutes=get_settings().task_escalate_after_minutes)
    tasks = db.scalars(select(CareTask).where(
        CareTask.time_of_day.is_not(None),
        (CareTask.ended_at.is_(None)) | (CareTask.ended_at > now - TASK_ALERT_LOOKBACK))).all()
    sent = 0
    for task in tasks:
        patient = db.get(User, task.patient_id)
        if patient is None or not patient.is_active or patient.role != "patient":
            continue
        tz = ZoneInfo(patient.timezone)
        today = now.astimezone(tz).date()
        for day in (today - timedelta(days=1), today):
            if not ct.scheduled_on(task, day, tz):
                continue
            late_since = ct.deadline(task, day, tz)
            if not (late_since <= now < late_since + TASK_ALERT_LOOKBACK):
                continue
            if db.scalar(select(TaskCompletion.id).where(TaskCompletion.task_id == task.id,
                                                         TaskCompletion.day == day)):
                continue
            when = ct.due_at(task, day, tz).strftime("%H:%M")
            message = (f"A care task for {patient.name} planned for {when} ({patient.timezone} time) "
                       f"on {day:%d %b} is not marked as done yet.")
            recipients = [("caregiver", u) for u in db.scalars(
                select(User).join(CareLink, CareLink.caregiver_id == User.id).where(
                    CareLink.patient_id == patient.id, CareLink.status == "active", User.is_active.is_(True)))]
            if now >= late_since + escalate and patient.organization_id:
                recipients += [("supervisor", u) for u in _alert_leaders(list(db.scalars(select(User).where(
                    User.role.in_(("supervisor", "manager")), User.is_active.is_(True),
                    User.organization_id == patient.organization_id))), lambda u: u.role)]
            for stage, person in recipients:
                # Supervisors also see it on the admin panel's bell, whatever happens to the email.
                if stage == "supervisor" and _claim_task_alert(db, task.id, day, person.id, "panel"):
                    notifications.missed_task_for_supervisor(db, person.id, patient.id, patient.name, message)
                    db.commit()
                if not _claim_task_alert(db, task.id, day, person.id, stage):
                    continue
                try:
                    ok = notify.email(person.email, emails.task_not_done(
                        person.name, patient.name, patient.id, ct.due_at(task, day, tz), day, patient.timezone,
                        stage == "supervisor", _company_name(db, patient.organization_id)))
                except Exception:  # noqa: BLE001
                    ok = False
                if ok:
                    sent += 1
                else:
                    _release_task_alert(db, task.id, day, person.id, stage)
    if sent:
        logger.info("Missed-task alerts sent: %d", sent)
    return sent
