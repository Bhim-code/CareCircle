"""Each company sets when a dose counts as missed and when its supervisors are alerted."""

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import delete

from app.db.models import Medicine, Reminder, RolePermission, Permission, Role
from app.jobs import notify, tasks
from app.services import mailer
from tests.helpers import join_company, link, sign_up, staff


@pytest.fixture(autouse=True)
def _clear():
    mailer.outbox.clear()
    notify.calls_made.clear()


@pytest.fixture
def team(client):
    """Harbour Care: supervisor Sue, patient Ana with caregiver Sam. Other Care: Rita."""
    sue = staff(client, "supervisor", "Sue")
    rita = staff(client, "supervisor", "Rita", organization="Other Care")
    ana = sign_up(client, "Ana", "patient")
    sam = sign_up(client, "Sam", "caregiver")
    join_company(ana)
    join_company(sam)
    link(client, ana, sam)
    mailer.outbox.clear()
    return sue, rita, ana, sam


def _own_company(client, person) -> dict:
    [company] = client.get("/admin/organizations", headers=person.auth).json()
    return company


def _reminder(db, patient_id: str, minutes_ago: int) -> uuid.UUID:
    med = Medicine(patient_id=uuid.UUID(patient_id), name="Metformin", times=["08:00"],
                   start_date=date(2026, 1, 1), end_date=date(2026, 1, 1))
    db.add(med)
    db.flush()
    r = Reminder(patient_id=med.patient_id, medicine_id=med.id,
                 scheduled_at=datetime.now(UTC) - timedelta(minutes=minutes_ago))
    db.add(r)
    db.commit()
    return r.id


def _sent_to():
    return sorted((m["To"], "supervisor" in m["Subject"]) for m in mailer.outbox
                  if "missed a dose" in m["Subject"])


def test_new_company_starts_at_10_and_5_minutes(client, team):
    company = _own_company(client, team[0])
    assert company["missedDoseAfterMinutes"] == 10
    assert company["missedDoseEscalateAfterMinutes"] == 5


def test_supervisor_changes_own_company_times(client, team):
    sue = team[0]
    company = _own_company(client, sue)
    response = client.patch(f"/admin/organizations/{company['id']}",
                            json={"missedDoseAfterMinutes": 20}, headers=sue.auth)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["missedDoseAfterMinutes"] == 20 and body["missedDoseEscalateAfterMinutes"] == 5
    response = client.patch(f"/admin/organizations/{company['id']}",
                            json={"missedDoseEscalateAfterMinutes": 0}, headers=sue.auth)
    assert response.json()["missedDoseEscalateAfterMinutes"] == 0
    assert _own_company(client, sue)["missedDoseAfterMinutes"] == 20


def test_times_are_checked(client, team):
    sue = team[0]
    url = f"/admin/organizations/{_own_company(client, sue)['id']}"
    for body in ({"missedDoseAfterMinutes": 0}, {"missedDoseAfterMinutes": 241},
                 {"missedDoseEscalateAfterMinutes": -1}, {}, {"name": "New name"}):
        assert client.patch(url, json=body, headers=sue.auth).status_code == 422, body


def test_only_own_company_and_only_with_the_permission(client, db, team):
    sue, rita, ana, sam = team
    other = _own_company(client, rita)
    assert client.patch(f"/admin/organizations/{other['id']}", json={"missedDoseAfterMinutes": 30},
                        headers=sue.auth).status_code == 404
    for person in (ana, sam):
        assert client.patch(f"/admin/organizations/{other['id']}", json={"missedDoseAfterMinutes": 30},
                            headers=person.auth).status_code == 403
    adm = staff(client, "admin")
    assert client.patch(f"/admin/organizations/{other['id']}", json={"missedDoseAfterMinutes": 30},
                        headers=adm.auth).json()["missedDoseAfterMinutes"] == 30
    # An admin can take the permission away from supervisors.
    db.execute(delete(RolePermission).where(
        RolePermission.role_id.in_(db.query(Role.id).filter(Role.kind == "supervisor").scalar_subquery()),
        RolePermission.permission_id.in_(db.query(Permission.id).filter(
            Permission.code == "company.settings").scalar_subquery())))
    db.commit()
    own = _own_company(client, sue)
    assert client.patch(f"/admin/organizations/{own['id']}", json={"missedDoseAfterMinutes": 30},
                        headers=sue.auth).status_code == 403


def test_alerts_follow_the_company_times(client, db, team):
    sue, rita, ana, sam = team
    _reminder(db, ana.id, minutes_ago=12)
    assert tasks.send_missed_dose_alerts(db) == 1  # 10 minutes passed: caregiver Sam
    assert _sent_to() == [(sam.email, False)]

    later = datetime.now(UTC) + timedelta(minutes=3)  # 15 minutes: supervisor Sue
    assert tasks.send_missed_dose_alerts(db, now=later) == 1
    assert _sent_to() == [(sam.email, False), (sue.email, True)]


def test_longer_company_times_delay_the_alerts(client, db, team):
    sue, rita, ana, sam = team
    company = _own_company(client, sue)
    client.patch(f"/admin/organizations/{company['id']}",
                 json={"missedDoseAfterMinutes": 30, "missedDoseEscalateAfterMinutes": 15}, headers=sue.auth)
    _reminder(db, ana.id, minutes_ago=20)
    assert tasks.send_missed_dose_alerts(db) == 0  # not yet 30 minutes
    now = datetime.now(UTC)
    assert tasks.send_missed_dose_alerts(db, now=now + timedelta(minutes=11)) == 1  # 31: Sam
    assert tasks.send_missed_dose_alerts(db, now=now + timedelta(minutes=20)) == 0  # 40: not yet 45
    assert tasks.send_missed_dose_alerts(db, now=now + timedelta(minutes=26)) == 1  # 46: Sue
    assert _sent_to() == [(sam.email, False), (sue.email, True)]


def test_status_follows_the_company_time(client, db, team):
    sue, rita, ana, sam = team
    _reminder(db, ana.id, minutes_ago=15)
    statuses = lambda: [r["status"] for r in client.get(  # noqa: E731
        f"/admin/patients/{ana.id}/reminders", headers=sue.auth).json()]
    assert statuses() == ["missed"]
    company = _own_company(client, sue)
    client.patch(f"/admin/organizations/{company['id']}", json={"missedDoseAfterMinutes": 60},
                 headers=sue.auth)
    assert statuses() == ["due"]


def test_patient_without_company_uses_the_default(client, db):
    bob = sign_up(client, "Bob", "patient")
    kim = sign_up(client, "Kim", "caregiver")
    link(client, bob, kim)
    mailer.outbox.clear()
    _reminder(db, bob.id, minutes_ago=9)
    assert tasks.send_missed_dose_alerts(db) == 0
    _reminder(db, bob.id, minutes_ago=11)
    assert tasks.send_missed_dose_alerts(db) == 1
    assert _sent_to() == [(kim.email, False)]
