"""When someone's permissions change, they and their company's supervisors are told."""

import pytest

from app.jobs import notify
from tests.helpers import join_company, sign_in, sign_up, staff


@pytest.fixture(autouse=True)
def _clear_pushes():
    notify.pushes_sent.clear()


@pytest.fixture
def team(client):
    sue = staff(client, "supervisor", "Sue")
    rita = staff(client, "supervisor", "Rita")          # same company as Sue
    olga = staff(client, "supervisor", "Olga", organization="Other Care")
    adm = staff(client, "admin", "Al")
    sam = sign_up(client, "Sam", "caregiver")
    join_company(sam)
    return sue, rita, olga, adm, sam


def _notes(client, who, **params):
    response = client.get("/notifications", headers=who.auth, params=params)
    assert response.status_code == 200, response.text
    return response.json()


def test_admin_gives_a_caregiver_a_permission(client, team):
    sue, rita, olga, adm, sam = team
    client.put("/me/push-token", json={"token": "ExponentPushToken[sam]"}, headers=sam.auth)
    client.put(f"/admin/users/{sam.id}/permissions", json={"permissions": ["entries.write.medical"]}, headers=adm.auth)

    mine = _notes(client, sam)
    assert mine["unread"] == 1
    [note] = mine["items"]
    assert note["title"] == "Your permissions changed" and note["actorName"] == "Al"
    assert "Given: Write medical records." in note["body"] and note["readAt"] is None
    # Pushed to Sam's phone too.
    assert [p["to"] for p in notify.pushes_sent] == ["ExponentPushToken[sam]"]
    # Both supervisors of Sam's company know; another company's does not; the admin gets nothing.
    for supervisor in (sue, rita):
        [note] = _notes(client, supervisor)["items"]
        assert note["title"] == "Sam's permissions changed" and "Al changed what Sam may do" in note["body"]
        assert note["aboutUserId"] == sam.id
    assert _notes(client, olga)["items"] == [] and _notes(client, adm)["items"] == []


def test_supervisor_takes_one_away(client, team):
    sue, rita, olga, adm, sam = team
    client.put(f"/admin/users/{sam.id}/permissions", json={"permissions": [], "revoked": ["documents.upload"]},
               headers=sue.auth)
    [note] = _notes(client, sam)["items"]
    assert "Taken away: Upload health documents" in note["body"] and "Sue changed" in note["body"]
    assert len(_notes(client, rita)["items"]) == 1
    assert _notes(client, sue)["items"] == []  # the one who did it is not told


def test_nothing_changed_nothing_sent(client, team):
    sue, rita, olga, adm, sam = team
    client.put(f"/admin/users/{sam.id}/permissions", json={"permissions": []}, headers=sue.auth)
    assert _notes(client, sam)["items"] == [] and _notes(client, rita)["items"] == []


def test_admin_changes_a_supervisor(client, team):
    sue, rita, olga, adm, sam = team
    client.put(f"/admin/users/{rita.id}/permissions", json={"permissions": [], "revoked": ["records.export"]},
               headers=adm.auth)
    [note] = _notes(client, rita)["items"]
    assert "Taken away: Export records and reminders to CSV" in note["body"]
    [note] = _notes(client, sue)["items"]
    assert note["title"] == "Rita's permissions changed"


def test_role_change_tells_everyone_it_changes(client, team):
    sue, rita, olga, adm, sam = team
    kim = sign_up(client, "Kim", "caregiver")
    join_company(kim, "Other Care")
    # Sam already lost "upload" personally, so taking it from the role changes nothing for him.
    client.put(f"/admin/users/{sam.id}/permissions", json={"permissions": [], "revoked": ["documents.upload"]},
               headers=adm.auth)
    for who in (sam, sue, rita):
        client.post("/notifications/read-all", headers=who.auth)
    role = {r["name"]: r for r in client.get("/admin/roles", headers=adm.auth).json()}["Caregiver"]
    new = [p for p in role["permissions"] if p != "documents.upload"] + ["entries.write.medical"]
    assert client.patch(f"/admin/roles/{role['id']}", json={"permissions": new}, headers=adm.auth).status_code == 200

    [kim_note] = _notes(client, kim)["items"]
    assert "changed what the Caregiver role may do" in kim_note["body"]
    assert "Given: Write medical records." in kim_note["body"] and "Taken away: Upload" in kim_note["body"]
    [sam_note] = _notes(client, sam, unreadOnly="true")["items"]
    assert "Taken away" not in sam_note["body"]
    # One summary per company's supervisors.
    [summary] = _notes(client, sue, unreadOnly="true")["items"]
    assert summary["title"] == "The Caregiver role changed" and "for 1 person in your company" in summary["body"]
    [summary] = _notes(client, olga)["items"]
    assert "for 1 person in your company" in summary["body"]


def test_read_one_and_all(client, team):
    sue, rita, olga, adm, sam = team
    for code in ("entries.write.medical", "entries.write.behavioural"):
        client.put(f"/admin/users/{sam.id}/permissions", json={"permissions": [code]}, headers=sue.auth)
    notes = _notes(client, sam)
    assert notes["unread"] == 2
    first = notes["items"][0]["id"]
    assert client.post(f"/notifications/{first}/read", headers=sam.auth).status_code == 204
    assert _notes(client, sam)["unread"] == 1
    assert len(_notes(client, sam, unreadOnly="true")["items"]) == 1
    assert client.post("/notifications/read-all", headers=sam.auth).status_code == 204
    assert _notes(client, sam)["unread"] == 0
    # Someone else's notification cannot be touched.
    rita_note = _notes(client, rita)["items"][0]["id"]
    assert client.post(f"/notifications/{rita_note}/read", headers=sam.auth).status_code == 404
    assert client.get("/notifications").status_code == 401


def test_patients_are_told_too(client, team):
    sue, rita, olga, adm, sam = team
    ana = sign_up(client, "Ana", "patient")
    join_company(ana)
    client.put(f"/admin/users/{ana.id}/permissions", json={"permissions": [], "revoked": ["entries.write.medical"]},
               headers=sue.auth)
    ana = sign_in(client, ana.email)
    [note] = _notes(client, ana)["items"]
    assert "Taken away: Write medical records." in note["body"]
