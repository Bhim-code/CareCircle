"""Assigning several caregivers, or several patients, in one go."""

from app.db.models import CareLink, Notification
from app.services import mailer
from tests.helpers import join_company, sign_up, staff


def _people(client, *names_and_roles, company="Harbour Care"):
    people = [sign_up(client, n, r) for n, r in names_and_roles]
    for p in people:
        join_company(p, company)
    return people


def _titles(db, person):
    return sorted(n.title for n in db.query(Notification).filter(Notification.user_id == person.id))


def test_one_caregiver_to_several_patients_with_one_message_each(client, db):
    sue = staff(client, "supervisor", "Sue")
    mia = staff(client, "manager", "Mia")
    urmila, bob, john = _people(client, ("Urmila", "caregiver"), ("Bob", "patient"), ("John", "patient"))
    mailer.outbox.clear()
    r = client.post(f"/admin/caregivers/{urmila.id}/patients", json={"patientIds": [bob.id, john.id]},
                    headers=sue.auth)
    assert r.status_code == 201, r.text
    assert sorted(p["name"] for p in r.json()["assigned"]) == ["Bob", "John"] and r.json()["already"] == []
    links = client.get("/care-links", headers=urmila.auth).json()
    assert sorted(l["patient"]["name"] for l in links) == ["Bob", "John"]
    # One message to Urmila naming both, one to each patient, one to the manager.
    assert _titles(db, urmila) == ["You've been assigned to Bob and John"]
    assert _titles(db, bob) == ["Urmila has been assigned as your caregiver"]
    assert _titles(db, mia) == ["2 caregiver assignments"]
    assert sorted(m["To"] for m in mailer.outbox) == sorted([urmila.email, bob.email, john.email, mia.email])


def test_several_caregivers_to_one_patient(client, db):
    sue = staff(client, "supervisor", "Sue")
    ana, sam, kim = _people(client, ("Ana", "patient"), ("Sam", "caregiver"), ("Kim", "caregiver"))
    r = client.post(f"/admin/patients/{ana.id}/caregivers", json={"caregiverIds": [sam.id, kim.id]},
                    headers=sue.auth)
    assert r.status_code == 201, r.text
    assert sorted(c["name"] for c in r.json()["caregivers"]) == ["Kim", "Sam"]
    assert _titles(db, ana) == ["Sam and Kim have been assigned as your caregivers"]
    assert _titles(db, sam) == ["You've been assigned to Ana"]


def test_already_assigned_ones_are_left_alone(client, db):
    sue = staff(client, "supervisor", "Sue")
    urmila, bob, john = _people(client, ("Urmila", "caregiver"), ("Bob", "patient"), ("John", "patient"))
    assert client.post(f"/admin/patients/{bob.id}/caregivers", json={"caregiverId": urmila.id},
                       headers=sue.auth).status_code == 201
    r = client.post(f"/admin/caregivers/{urmila.id}/patients", json={"patientIds": [bob.id, john.id]},
                    headers=sue.auth)
    assert r.status_code == 201
    assert [p["name"] for p in r.json()["assigned"]] == ["John"]
    assert [p["name"] for p in r.json()["already"]] == ["Bob"]
    assert db.query(CareLink).filter(CareLink.status == "active").count() == 2
    again = client.post(f"/admin/caregivers/{urmila.id}/patients", json={"patientIds": [bob.id, john.id]},
                        headers=sue.auth)
    assert again.status_code == 409 and again.json()["error"]["code"] == "already_linked"


def test_all_or_nothing_when_one_is_not_allowed(client, db):
    sue = staff(client, "supervisor", "Sue")
    staff(client, "supervisor", "Ola", organization="Bay Care")
    urmila, bob, john = _people(client, ("Urmila", "caregiver"), ("Bob", "patient"), ("John", "patient"))
    (bea,) = _people(client, ("Bea", "patient"), company="Bay Care")
    # Another company's patient: nothing is assigned.
    r = client.post(f"/admin/caregivers/{urmila.id}/patients", json={"patientIds": [bob.id, bea.id]},
                    headers=sue.auth)
    assert r.status_code == 404
    # A turned-off patient: nothing is assigned.
    assert client.delete(f"/admin/users/{john.id}", headers=sue.auth).status_code == 204
    r = client.post(f"/admin/caregivers/{urmila.id}/patients", json={"patientIds": [bob.id, john.id]},
                    headers=sue.auth)
    assert r.status_code == 422 and "John" in r.json()["error"]["message"]
    assert db.query(CareLink).count() == 0
    assert db.query(Notification).filter(Notification.kind == "care.linked").count() == 0


def test_needs_the_permission_and_at_least_one(client):
    sue = staff(client, "supervisor", "Sue")
    al = staff(client, "admin", "Al")
    urmila, bob = _people(client, ("Urmila", "caregiver"), ("Bob", "patient"))
    r = client.post(f"/admin/patients/{bob.id}/caregivers", json={"caregiverIds": []}, headers=sue.auth)
    assert r.status_code == 422
    assert client.post(f"/admin/caregivers/{urmila.id}/patients", json={"patientIds": []},
                       headers=sue.auth).status_code == 422
    client.put(f"/admin/users/{sue.id}/permissions", json={"permissions": [], "revoked": ["links.manage"]},
               headers=al.auth)
    assert client.post(f"/admin/caregivers/{urmila.id}/patients", json={"patientIds": [bob.id]},
                       headers=sue.auth).status_code == 403
