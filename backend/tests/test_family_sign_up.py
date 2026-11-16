"""A family member signs up, creates a family group and runs it as its manager."""

import uuid
from datetime import UTC, date, datetime, timedelta

from app.db.models import Medicine, Notification, Organization, Reminder, User
from app.jobs import tasks as jobs
from app.services import mailer
from tests.helpers import PASSWORD, join_company, sign_up, staff

FAMILY = {"name": "Fern Henderson", "email": "fern@test.example", "password": PASSWORD,
          "accountType": "family", "familyName": "The Hendersons", "timezone": "America/St_Johns"}


def _fern(client):
    token = client.post("/auth/sign-in", json={"email": "fern@test.example", "password": PASSWORD}).json()["accessToken"]
    return {"Authorization": f"Bearer {token}"}


def _dose_an_hour_ago(db, patient_id: uuid.UUID) -> None:
    med = Medicine(patient_id=patient_id, name="Metformin", times=["08:00"],
                   start_date=date(2026, 1, 1), end_date=date(2026, 1, 1))
    db.add(med)
    db.flush()
    db.add(Reminder(patient_id=patient_id, medicine_id=med.id, scheduled_at=datetime.now(UTC) - timedelta(hours=1)))
    db.commit()


def test_family_sign_up_makes_a_group_and_its_manager(client, db):
    mailer.outbox.clear()
    r = client.post("/auth/sign-up", json=FAMILY)
    assert r.status_code == 201, r.text
    # The app sees a staff account and tells them to use the admin page.
    assert r.json()["user"]["role"] == "manager"
    fern = db.query(User).filter(User.email == "fern@test.example").one()
    group = db.get(Organization, fern.organization_id)
    assert (group.name, group.kind) == ("The Hendersons", "family")
    assert fern.role_id is not None and fern.requested_role is None
    # The email says where to go.
    [email] = mailer.outbox
    assert email["To"] == "fern@test.example" and "The Hendersons" in email["Subject"]
    assert "admin page" in mailer.text_of(email)
    # She signs in to the admin panel and may do everything in her group.
    me = client.get("/admin/me", headers=_fern(client))
    assert me.status_code == 200 and "links.manage" in me.json()["permissions"]


def test_family_names_may_repeat(client):
    assert client.post("/auth/sign-up", json=FAMILY).status_code == 201
    assert client.post("/auth/sign-up", json={**FAMILY, "email": "other@test.example"}).status_code == 201


def test_family_sign_up_needs_a_name_and_no_role(client):
    r = client.post("/auth/sign-up", json={**FAMILY, "familyName": "  "})
    assert r.status_code == 422 and "familyName" in r.json()["error"]["fields"]
    r = client.post("/auth/sign-up", json={**FAMILY, "role": "patient"})
    assert r.status_code == 422 and "role" in r.json()["error"]["fields"]
    assert client.post("/auth/sign-up", json={**FAMILY, "familyName": "x" * 81}).status_code == 422


def test_email_already_used(client, db):
    assert client.post("/auth/sign-up", json=FAMILY).status_code == 201
    r = client.post("/auth/sign-up", json={**FAMILY, "familyName": "Another"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "email_taken"
    assert db.query(Organization).count() == 1  # no empty group left behind


def test_a_family_group_does_not_capture_new_sign_ups(client, db):
    # With one company, new sign-ups join it; a family group must not change that.
    staff(client, "supervisor", "Sue")
    assert client.post("/auth/sign-up", json=FAMILY).status_code == 201
    assert client.post("/auth/sign-up", json={"name": "Ana", "email": "ana@test.example",
                                              "password": PASSWORD}).status_code == 201
    ana = db.query(User).filter(User.email == "ana@test.example").one()
    assert db.get(Organization, ana.organization_id).kind == "company"


def test_the_family_manager_adds_a_patient_and_gets_missed_dose_alerts(client, db):
    assert client.post("/auth/sign-up", json=FAMILY).status_code == 201
    fern = db.query(User).filter(User.email == "fern@test.example").one()
    roles = client.get("/admin/roles", headers=_fern(client)).json()
    patient_role = next(r for r in roles if r["kind"] == "patient")
    made = client.post("/admin/users", json={"name": "Grandpa Joe", "email": "joe@test.example",
                                            "roleId": patient_role["id"]}, headers=_fern(client))
    assert made.status_code == 201, made.text
    assert made.json()["person"]["company"]["name"] == "The Hendersons"
    _dose_an_hour_ago(db, uuid.UUID(made.json()["person"]["id"]))
    mailer.outbox.clear()
    jobs.send_missed_dose_alerts(db)
    # No supervisor in the group: the manager is alerted.
    assert [m["To"] for m in mailer.outbox] == ["fern@test.example"]
    assert db.query(Notification).filter(Notification.user_id == fern.id,
                                         Notification.kind == "dose.missed").count() == 1


def test_a_company_with_supervisors_does_not_alert_its_managers(client, db):
    sue = staff(client, "supervisor", "Sue")
    staff(client, "manager", "Mia")
    ana = sign_up(client, "Ana", "patient")
    join_company(ana)
    _dose_an_hour_ago(db, uuid.UUID(ana.id))
    mailer.outbox.clear()
    jobs.send_missed_dose_alerts(db)
    assert [m["To"] for m in mailer.outbox] == [sue.email]


def test_platform_owner_sees_family_groups_marked_as_such(client):
    al = staff(client, "admin", "Al")
    assert client.post("/auth/sign-up", json=FAMILY).status_code == 201
    groups = {c["name"]: c["kind"] for c in client.get("/admin/organizations", headers=al.auth).json()}
    assert groups == {"The Hendersons": "family"}
