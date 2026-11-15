"""The overview's daily adherence trend, for the line graph on the admin panel."""

import uuid
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.db.models import Medicine, Reminder
from tests.helpers import join_company, sign_up, staff

ST_JOHNS = ZoneInfo("America/St_Johns")


def _setup(client, db, doses):
    """doses: (scheduled_at, taken) pairs for one patient in the supervisor's company."""
    ana = sign_up(client, "Ana", "patient")
    med = Medicine(patient_id=uuid.UUID(ana.id), name="Metformin", times=["08:00"],
                   start_date=date(2026, 1, 1), end_date=date(2026, 1, 1))
    db.add(med)
    db.flush()
    db.add_all([Reminder(patient_id=med.patient_id, medicine_id=med.id, scheduled_at=at,
                         acknowledged_at=at if taken else None) for at, taken in doses])
    db.commit()
    sup = staff(client, "supervisor", "Sue")
    join_company(ana)
    return sup


def _local(days_ago, hour, tz):
    day = datetime.now(tz).date() - timedelta(days=days_ago)
    return datetime.combine(day, time(hour), tzinfo=tz).astimezone(UTC)


def test_one_point_per_day_today_last_with_gaps_for_empty_days(client, db):
    sup = _setup(client, db, [
        (_local(1, 9, UTC), True), (_local(1, 15, UTC), False),
        (_local(3, 9, UTC), True), (_local(3, 15, UTC), True),
        (_local(20, 9, UTC), False),  # older than 14 days: left out
    ])
    trend = client.get("/admin/overview?timezone=UTC", headers=sup.auth).json()["adherenceTrend"]
    assert len(trend) == 14
    today = datetime.now(UTC).date()
    assert trend[-1]["day"] == today.isoformat()
    assert trend[0]["day"] == (today - timedelta(days=13)).isoformat()
    by_day = {p["day"]: p for p in trend}
    yesterday = by_day[(today - timedelta(days=1)).isoformat()]
    assert (yesterday["due"], yesterday["taken"], yesterday["rate"]) == (2, 1, 0.5)
    assert by_day[(today - timedelta(days=3)).isoformat()]["rate"] == 1.0
    assert by_day[(today - timedelta(days=2)).isoformat()] == {
        "day": (today - timedelta(days=2)).isoformat(), "due": 0, "taken": 0, "rate": None}


def test_days_follow_the_viewers_time_zone(client, db):
    # 22:00 in St. John's two days ago is already the next day in UTC.
    at = _local(2, 22, ST_JOHNS)
    sup = _setup(client, db, [(at, True)])
    local_day = at.astimezone(ST_JOHNS).date().isoformat()
    utc_day = at.date().isoformat()
    assert local_day != utc_day
    trend = client.get("/admin/overview?timezone=America/St_Johns", headers=sup.auth).json()["adherenceTrend"]
    days = {p["day"]: p["due"] for p in trend}
    assert days[local_day] == 1 and days.get(utc_day, 0) == 0


def test_open_doses_do_not_count_yet(client, db):
    sup = _setup(client, db, [(datetime.now(UTC) - timedelta(minutes=2), False)])
    trend = client.get("/admin/overview?timezone=UTC", headers=sup.auth).json()["adherenceTrend"]
    assert trend[-1]["due"] == 0 and trend[-1]["rate"] is None


def test_another_companys_doses_are_not_in_the_trend(client, db):
    sup = _setup(client, db, [(_local(1, 9, UTC), True)])
    staff(client, "supervisor", "Ola", organization="Bay Care")
    other = sign_up(client, "Olga", "patient")
    join_company(other, "Bay Care")
    med = Medicine(patient_id=uuid.UUID(other.id), name="X", times=["08:00"],
                   start_date=date(2026, 1, 1), end_date=date(2026, 1, 1))
    db.add(med)
    db.flush()
    db.add(Reminder(patient_id=med.patient_id, medicine_id=med.id, scheduled_at=_local(1, 10, UTC)))
    db.commit()
    trend = client.get("/admin/overview?timezone=UTC", headers=sup.auth).json()["adherenceTrend"]
    assert sum(p["due"] for p in trend) == 1
