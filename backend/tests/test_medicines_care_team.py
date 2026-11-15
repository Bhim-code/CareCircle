"""Medicines are managed by the care team (caregivers in the app, supervisors in the panel)."""

import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import select

from app.db.models import AccessLog
from tests.helpers import join_company, link, sign_up, staff

TODAY = datetime.now(UTC).date().isoformat()
BODY = {"name": "Metformin", "dosage": "500 mg, 1 tablet", "times": ["08:00", "20:00"], "startDate": TODAY}


@pytest.fixture
def team(client):
    """Harbour Care: supervisor Sue, patient Ana with caregiver Sam. Other Care: Rita and Otto."""
    sue = staff(client, "supervisor", "Sue")
    ana = sign_up(client, "Ana", "patient")
    sam = sign_up(client, "Sam", "caregiver")
    join_company(ana)
    join_company(sam)
    link(client, ana, sam)
    rita = staff(client, "supervisor", "Rita", organization="Other Care")
    otto = sign_up(client, "Otto", "patient")
    join_company(otto, "Other Care")
    return sue, ana, sam, rita, otto


def test_supervisor_adds_changes_and_stops_a_medicine_in_the_panel(client, team):
    sue, ana, *_ = team
    added = client.post(f"/admin/patients/{ana.id}/medicines", json=BODY, headers=sue.auth)
    assert added.status_code == 201, added.text
    medicine = added.json()
    assert medicine["addedBy"]["name"] == "Sue" and medicine["dosage"] == "500 mg, 1 tablet"
    changed = client.patch(f"/admin/medicines/{medicine['id']}", json={"dosage": "1000 mg"}, headers=sue.auth)
    assert changed.status_code == 200 and changed.json()["dosage"] == "1000 mg"
    assert client.delete(f"/admin/medicines/{medicine['id']}", headers=sue.auth).status_code == 204
    [listed] = client.get(f"/admin/patients/{ana.id}/medicines", headers=sue.auth).json()
    assert listed["stoppedAt"] and listed["dosage"] == "1000 mg"
    detail = client.get(f"/admin/patients/{ana.id}", headers=sue.auth).json()
    assert detail["medicines"][0]["dosage"] == "1000 mg"
    # The patient sees it in the app too.
    assert client.get("/medicines", headers=ana.auth).json()[0]["id"] == medicine["id"]


def test_supervisors_only_manage_their_own_company(client, team):
    sue, ana, _, rita, otto = team
    assert client.post(f"/admin/patients/{otto.id}/medicines", json=BODY, headers=sue.auth).status_code == 404
    mine = client.post(f"/admin/patients/{ana.id}/medicines", json=BODY, headers=sue.auth).json()
    assert client.delete(f"/admin/medicines/{mine['id']}", headers=rita.auth).status_code == 404
    assert client.get(f"/admin/patients/{ana.id}/medicines", headers=rita.auth).status_code == 404


def test_dosage_shows_on_reminders(client, team):
    _, ana, sam, *_ = team
    client.post("/medicines", json={**BODY, "times": ["23:59"]}, headers=sam.auth)
    reminders = client.get(f"/reminders?day={TODAY}&timezone=UTC", headers=ana.auth).json()
    assert reminders and reminders[0]["dosage"] == "500 mg, 1 tablet"


def test_caregiver_with_two_patients_must_say_which(client, team):
    _, ana, sam, *_ = team
    bea = sign_up(client, "Bea", "patient")
    link(client, bea, sam)
    missing = client.post("/medicines", json=BODY, headers=sam.auth)
    assert missing.status_code == 422 and "patientId" in missing.json()["error"]["fields"]
    added = client.post("/medicines", json={**BODY, "patientId": bea.id}, headers=sam.auth)
    assert added.status_code == 201 and added.json()["patientId"] == bea.id
    assert {m["patientId"] for m in client.get("/medicines", headers=sam.auth).json()} == {bea.id}
    assert client.get(f"/medicines?patientId={ana.id}", headers=sam.auth).json() == []


def test_unlinked_caregivers_cannot_touch_medicines(client, team):
    _, ana, sam, *_ = team
    eve = sign_up(client, "Eve", "caregiver")
    added = client.post("/medicines", json=BODY, headers=sam.auth).json()
    assert client.post("/medicines", json={**BODY, "patientId": ana.id}, headers=eve.auth).status_code == 404
    assert client.patch(f"/medicines/{added['id']}", json={"dosage": "x"}, headers=eve.auth).status_code == 404
    assert client.delete(f"/medicines/{added['id']}", headers=eve.auth).status_code == 404
    assert client.get(f"/medicines?patientId={ana.id}", headers=eve.auth).status_code == 404


def test_caregiver_changes_dosage_and_it_is_logged(client, db, team):
    _, ana, sam, *_ = team
    added = client.post("/medicines", json=BODY, headers=sam.auth).json()
    assert client.patch(f"/medicines/{added['id']}", json={"dosage": "250 mg"}, headers=sam.auth).json()["dosage"] == "250 mg"
    actions = set(db.scalars(select(AccessLog.action).where(AccessLog.patient_id == uuid.UUID(ana.id))))
    assert {"medicine.add", "medicine.change"} <= actions


def test_supervisor_can_take_the_permission_away_from_caregivers(client, team):
    sue, ana, sam, *_ = team
    roles = {r["name"]: r for r in client.get("/admin/roles", headers=sue.auth).json()}
    caregiver = roles["Caregiver"]
    keep = [p for p in caregiver["permissions"] if p != "medicines.manage"]
    assert "medicines.manage" in caregiver["permissions"]
    client.patch(f"/admin/roles/{caregiver['id']}", json={"permissions": keep}, headers=sue.auth)
    refused = client.post("/medicines", json=BODY, headers=sam.auth)
    assert refused.status_code == 403
    assert client.get("/medicines", headers=sam.auth).status_code == 200  # can still read
