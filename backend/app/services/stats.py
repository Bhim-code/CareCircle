"""Numbers for the admin overview and patient pages, always counted from the database."""

import uuid
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import and_, case, func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import utcnow
from app.db.models import Organization, Reminder, User


def missed_after() -> timedelta:
    """The window for patients without a company (settings)."""
    return timedelta(minutes=get_settings().missed_dose_after_minutes)


def missed_after_for(db: Session, patient_ids) -> dict[uuid.UUID, timedelta]:
    """Each patient's window: their company's setting, or the default without a company."""
    ids = list(patient_ids)
    rows = db.execute(select(User.id, Organization.missed_dose_after_minutes)
                      .outerjoin(Organization, Organization.id == User.organization_id)
                      .where(User.id.in_(ids))) if ids else []
    default = missed_after()
    return {pid: timedelta(minutes=m) if m is not None else default for pid, m in rows}


def _missed_at():
    """SQL: the moment a reminder counts as missed (scheduled time + its company's window)."""
    minutes = (select(Organization.missed_dose_after_minutes)
               .join(User, User.organization_id == Organization.id)
               .where(User.id == Reminder.patient_id).scalar_subquery())
    return Reminder.scheduled_at + func.make_interval(
        0, 0, 0, 0, 0, func.coalesce(minutes, get_settings().missed_dose_after_minutes))


def reminder_status(scheduled_at: datetime, acknowledged_at: datetime | None,
                    now: datetime | None = None, skipped_at: datetime | None = None,
                    window: timedelta | None = None) -> str:
    """Due from the scheduled time until the window ends (the company's setting, see
    missed_after_for), then missed. A dose the patient chose to skip is "skipped", never "missed"."""
    now = now or utcnow()
    if acknowledged_at is not None:
        return "taken"
    if skipped_at is not None:
        return "skipped"
    if now < scheduled_at:
        return "upcoming"
    if now < scheduled_at + (window if window is not None else missed_after()):
        return "due"
    return "missed"


def _in_company(query, organization_id: uuid.UUID | None):
    """Limit a reminders query to patients of one company (None = everyone)."""
    if organization_id is None:
        return query
    return query.where(Reminder.patient_id.in_(
        select(User.id).where(User.organization_id == organization_id)))


def reminder_counts(db: Session, start: datetime, end: datetime,
                    patient_id: uuid.UUID | None = None,
                    organization_id: uuid.UUID | None = None) -> dict[str, int]:
    now = utcnow()
    taken = Reminder.acknowledged_at.is_not(None)
    skipped = and_(Reminder.acknowledged_at.is_(None), Reminder.skipped_at.is_not(None))
    open_ = and_(Reminder.acknowledged_at.is_(None), Reminder.skipped_at.is_(None))
    missed_at = _missed_at()
    query = select(
        func.count(),
        func.count().filter(taken),
        func.count().filter(skipped),
        func.count().filter(and_(open_, missed_at <= now)),
        func.count().filter(and_(open_, Reminder.scheduled_at <= now, missed_at > now)),
        func.count().filter(and_(open_, Reminder.scheduled_at > now)),
    ).where(Reminder.scheduled_at >= start, Reminder.scheduled_at < end)
    if patient_id:
        query = query.where(Reminder.patient_id == patient_id)
    query = _in_company(query, organization_id)
    total, taken_n, skipped_n, missed, due, upcoming = db.execute(query).one()
    return {"total": total, "taken": taken_n, "skipped": skipped_n, "missed": missed, "due": due,
            "upcoming": upcoming}


def adherence(db: Session, days: int = 7, patient_id: uuid.UUID | None = None,
              organization_id: uuid.UUID | None = None) -> float | None:
    """Confirmed doses / doses whose confirmation window has closed, over the last N days.
    Skipped doses count as not taken: skipping is a choice, but the dose was still not taken."""
    now = utcnow()
    closed = _missed_at() <= now
    query = select(
        func.count(),
        func.sum(case((Reminder.acknowledged_at.is_not(None), 1), else_=0)),
    ).where(Reminder.scheduled_at >= now - timedelta(days=days), closed)
    if patient_id:
        query = query.where(Reminder.patient_id == patient_id)
    query = _in_company(query, organization_id)
    total, taken = db.execute(query).one()
    return round((taken or 0) / total, 3) if total else None


def adherence_by_day(db: Session, tz: ZoneInfo, days: int = 14,
                     organization_id: uuid.UUID | None = None) -> list[dict]:
    """The same share as adherence(), one value per calendar day in the viewer's time zone,
    oldest first, today last. Only doses whose window has closed count; a day without any
    has rate None (a gap in the trend, not a zero)."""
    now = utcnow()
    today = now.astimezone(tz).date()
    first = today - timedelta(days=days - 1)
    start = datetime.combine(first, datetime.min.time(), tzinfo=tz)
    local_day = func.date(func.timezone(tz.key, Reminder.scheduled_at))
    query = (select(local_day, func.count(),
                    func.sum(case((Reminder.acknowledged_at.is_not(None), 1), else_=0)))
             .where(Reminder.scheduled_at >= start, _missed_at() <= now)
             .group_by(local_day))
    query = _in_company(query, organization_id)
    found = {day: (total, taken or 0) for day, total, taken in db.execute(query).all()}
    out = []
    for i in range(days):
        day: date = first + timedelta(days=i)
        total, taken = found.get(day, (0, 0))
        out.append({"day": day, "due": total, "taken": taken,
                    "rate": round(taken / total, 3) if total else None})
    return out
