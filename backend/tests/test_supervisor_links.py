"""Supervisors link caregivers to patients from the admin panel, and unlink them."""

import uuid

from app.db.models import CareLink, Notification
from app.jobs import notify
from tests.helpers import join_company, link, sign_up, staff


def _team(client, company="Harbour Care", patient="Ana", caregiver="Sam"):
    ana = sign_up(client, patient, "patient")
    sam = sign_up(client, caregiver, "caregiver")
    for person in (ana, sam):
        join_company(person, company)
    return ana, sam


def _link(client, who, patient, caregiver):
    return client.post(f"/admin/patients/{patient.id}/caregivers",
                       json={"caregiverId": caregiver.id}, headers=who.auth)


def test_supervisor_links_and_unlinks_and_both_are_told(client, db):
    sue = staff(client, "supervisor", "Sue")
    ana, sam = _team(client)
    r = _link(client, sue, ana, sam)
    assert r.status_code == 201, r.text
    assert [c["name"] for c in r.json()["caregivers"]] == ["Sam"]
    # The caregiver now sees the patient in the app, at once (no invitation to accept).
    links = client.get("/care-links", headers=sam.auth).json()
    assert [(l["status"], l["patient"]["name"]) for l in links] == [("active", "Ana")]
    titles = {n.title for n in db.query(Notification)}
    assert {"You've been assigned to Ana", "Sam has been assigned as your caregiver"} <= titles

    assert _link(client, sue, ana, sam).status_code == 409  # already linked

    r = client.delete(f"/admin/patients/{ana.id}/caregivers/{sam.id}", headers=sue.auth)
    assert r.status_code == 204
    assert client.get("/care-links", headers=sam.auth).json() == []
    assert client.get(f"/admin/patients/{ana.id}", headers=sue.auth).json()["caregivers"] == []
    titles = {n.title for n in db.query(Notification)}
    assert {"You're no longer assigned to Ana", "Sam is no longer your caregiver"} <= titles
    assert client.delete(f"/admin/patients/{ana.id}/caregivers/{sam.id}", headers=sue.auth).status_code == 404

    assert _link(client, sue, ana, sam).status_code == 201  # can be linked again later


def test_an_open_invitation_becomes_the_link(client, db):
    # Invited in the app before Ana joined the company.
    ana = sign_up(client, "Ana", "patient")
    sam = sign_up(client, "Sam", "caregiver")
    assert client.post("/care-links/invitations", json={"email": sam.email}, headers=ana.auth).status_code == 201
    sue = staff(client, "supervisor", "Sue")
    join_company(ana)
    join_company(sam)
    assert _link(client, sue, ana, sam).status_code == 201
    rows = db.query(CareLink).filter(CareLink.patient_id == uuid.UUID(ana.id)).all()
    assert [(l.status, str(l.caregiver_id)) for l in rows] == [("active", sam.id)]


def test_existing_app_link_is_reported_as_already_linked(client):
    sue = staff(client, "supervisor", "Sue")
    ana, sam = _team(client)
    link(client, ana, sam)
    r = _link(client, sue, ana, sam)
    assert r.status_code == 409 and r.json()["error"]["code"] == "already_linked"


def test_only_people_of_the_supervisors_company(client):
    sue = staff(client, "supervisor", "Sue")
    staff(client, "supervisor", "Ola", organization="Bay Care")
    ana, _ = _team(client)
    bay_ana, bay_sam = _team(client, "Bay Care", "Bea", "Ben")
    assert _link(client, sue, bay_ana, bay_sam).status_code == 404  # another company's patient
    assert _link(client, sue, ana, bay_sam).status_code == 404       # another company's caregiver


def test_admin_cannot_link_across_companies(client):
    al = staff(client, "admin", "Al")
    staff(client, "supervisor", "Sue")
    staff(client, "supervisor", "Ola", organization="Bay Care")
    ana, _ = _team(client)
    _, bay_sam = _team(client, "Bay Care", "Bea", "Ben")
    r = _link(client, al, ana, bay_sam)
    assert r.status_code == 422 and "different companies" in r.json()["error"]["message"]


def test_wrong_kinds_and_turned_off_accounts_are_refused(client):
    sue = staff(client, "supervisor", "Sue")
    ana, sam = _team(client)
    other = sign_up(client, "Pat", "patient")
    join_company(other)
    assert _link(client, sue, ana, other).status_code == 404  # a patient is not a caregiver
    assert client.delete(f"/admin/users/{sam.id}", headers=sue.auth).status_code == 204  # turned off
    assert _link(client, sue, ana, sam).status_code == 422


def test_supervisors_have_it_by_default_and_only_an_admin_takes_it_away(client):
    sue = staff(client, "supervisor", "Sue")
    ola = staff(client, "supervisor", "Ola")
    al = staff(client, "admin", "Al")
    ana, sam = _team(client)
    assert "links.manage" in client.get("/me", headers=sue.auth).json()["permissions"]
    assert _link(client, sue, ana, sam).status_code == 201
    # A supervisor cannot take it from themselves or from another supervisor.
    for target in (sue, ola):
        r = client.put(f"/admin/users/{target.id}/permissions",
                       json={"permissions": [], "revoked": ["links.manage"]}, headers=sue.auth)
        assert r.status_code == 403
    # The admin takes it away from Sue only: she can no longer assign or remove.
    r = client.put(f"/admin/users/{sue.id}/permissions",
                   json={"permissions": [], "revoked": ["links.manage"]}, headers=al.auth)
    assert r.status_code == 200, r.text
    assert client.delete(f"/admin/patients/{ana.id}/caregivers/{sam.id}", headers=sue.auth).status_code == 403
    assert "links.manage" in client.get("/me", headers=ola.auth).json()["permissions"]  # Ola keeps it
    # The admin can always assign and remove, and gives it back whenever they want.
    assert client.delete(f"/admin/patients/{ana.id}/caregivers/{sam.id}", headers=al.auth).status_code == 204
    r = client.put(f"/admin/users/{sue.id}/permissions", json={"permissions": [], "revoked": []}, headers=al.auth)
    assert r.status_code == 200
    assert _link(client, sue, ana, sam).status_code == 201


def test_only_an_admin_changes_it_for_the_whole_supervisor_role(client):
    sue = staff(client, "supervisor", "Sue")
    al = staff(client, "admin", "Al")
    role = next(r for r in client.get("/admin/roles", headers=al.auth).json() if r["kind"] == "supervisor")
    assert "links.manage" in role["permissions"]
    without = [c for c in role["permissions"] if c != "links.manage"]
    assert client.patch(f"/admin/roles/{role['id']}", json={"permissions": without}, headers=sue.auth).status_code == 403
    assert client.patch(f"/admin/roles/{role['id']}", json={"permissions": without}, headers=al.auth).status_code == 200
    assert "links.manage" not in client.get("/me", headers=sue.auth).json()["permissions"]


def test_caregiver_gets_a_push_when_linked(client, db):
    sue = staff(client, "supervisor", "Sue")
    ana, sam = _team(client)
    assert client.put("/me/push-token", json={"token": "ExponentPushToken[sam]"}, headers=sam.auth).status_code == 204
    notify.pushes_sent.clear()
    assert _link(client, sue, ana, sam).status_code == 201
    assert any("assigned to Ana" in str(p) for p in notify.pushes_sent)


def test_company_patients_cannot_invite_in_the_app(client):
    staff(client, "supervisor", "Sue")
    ana, sam = _team(client)
    r = client.post("/care-links/invitations", json={"email": sam.email}, headers=ana.auth)
    assert r.status_code == 403 and r.json()["error"]["code"] == "linked_by_supervisor"
    assert client.get("/me", headers=ana.auth).json()["canInviteCaregivers"] is False


def test_patients_without_a_company_still_invite(client):
    ana = sign_up(client, "Ana", "patient")
    sam = sign_up(client, "Sam", "caregiver")
    assert client.get("/me", headers=ana.auth).json()["canInviteCaregivers"] is True
    assert client.get("/me", headers=sam.auth).json()["canInviteCaregivers"] is False
    link(client, ana, sam)  # invite + accept in the app
    assert [l["status"] for l in client.get("/care-links", headers=sam.auth).json()] == ["active"]


def test_old_invitation_cannot_be_accepted_once_the_patient_is_in_a_company(client):
    ana = sign_up(client, "Ana", "patient")
    sam = sign_up(client, "Sam", "caregiver")
    invite = client.post("/care-links/invitations", json={"email": sam.email}, headers=ana.auth)
    assert invite.status_code == 201
    sue = staff(client, "supervisor", "Sue")
    join_company(ana)
    join_company(sam)
    r = client.post(f"/care-links/invitations/{invite.json()['id']}/accept", headers=sam.auth)
    assert r.status_code == 403 and r.json()["error"]["code"] == "linked_by_supervisor"
    # The supervisor can still link them, and the invitation becomes the link.
    assert _link(client, sue, ana, sam).status_code == 201
