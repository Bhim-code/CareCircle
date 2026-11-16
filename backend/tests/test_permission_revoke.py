"""A manager can take a role permission away from one person, and give it back.
Supervisors manage patients' and caregivers' permissions; only admins manage supervisors'."""

import pytest

from tests.helpers import join_company, link, sign_in, sign_up, staff


@pytest.fixture
def team(client):
    sue = staff(client, "supervisor", "Sue")
    adm = staff(client, "admin", "Al")
    sam = sign_up(client, "Sam", "caregiver")
    join_company(sam)
    return sue, adm, sam


def _put(client, who, person, extra, revoked=None):
    body = {"permissions": extra}
    if revoked is not None:
        body["revoked"] = revoked
    return client.put(f"/admin/users/{person.id}/permissions", json=body, headers=who.auth)


def _effective(client, who, person):
    return set(client.get(f"/admin/users/{person.id}", headers=who.auth).json()["effectivePermissions"])


def test_supervisor_removes_a_role_permission_from_one_caregiver(client, team):
    sue, adm, sam = team
    assert "documents.upload" in _effective(client, sue, sam)
    response = _put(client, sue, sam, [], ["documents.upload"])
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["revokedPermissions"] == ["documents.upload"]
    assert "documents.upload" in body["rolePermissions"]  # the role itself is unchanged
    assert "documents.upload" not in body["effectivePermissions"]
    # The caregiver's own app sees it at once.
    mine = client.get("/me", headers=sam.auth).json()["permissions"]
    assert "documents.upload" not in mine and "documents.view" in mine
    # And the server enforces it.
    ana = sign_up(client, "Ana", "patient")
    link(client, ana, sam)  # so only the missing permission can stop the upload
    assert client.post("/health-records", headers=sam.auth, data={"title": "x", "category": "lab_report", "patientId": ana.id},
                       files={"file": ("a.pdf", b"%PDF-1.4\n", "application/pdf")}).status_code == 403
    # Other caregivers with the same role keep it.
    kim = sign_up(client, "Kim", "caregiver")
    join_company(kim)
    assert "documents.upload" in _effective(client, sue, kim)


def test_giving_it_back(client, team):
    sue, adm, sam = team
    _put(client, sue, sam, [], ["documents.upload"])
    back = _put(client, sue, sam, [], []).json()
    assert back["revokedPermissions"] == [] and "documents.upload" in back["effectivePermissions"]


def test_leaving_revoked_out_keeps_what_was_removed(client, team):
    sue, adm, sam = team
    _put(client, sue, sam, [], ["documents.upload"])
    body = _put(client, sue, sam, ["entries.write.medical"]).json()  # older form: extras only
    assert body["revokedPermissions"] == ["documents.upload"]
    assert body["extraPermissions"] == ["entries.write.medical"]


def test_only_role_permissions_can_be_removed(client, team):
    sue, adm, sam = team
    assert _put(client, sue, sam, [], ["entries.write.medical"]).status_code == 422  # not in Caregiver
    assert _put(client, sue, sam, [], ["fly.to.moon"]).status_code == 422


def test_only_a_manager_changes_a_supervisors_permissions(client, team):
    sue, adm, sam = team
    rita = staff(client, "supervisor", "Rita")  # same company as Sue
    refused = _put(client, sue, rita, [], ["records.export"])
    assert refused.status_code == 403 and "Only a manager" in refused.json()["error"]["message"]
    assert client.get(f"/admin/users/{rita.id}", headers=sue.auth).json()["permissionsLockedReason"].startswith(
        "Only a manager")
    done = _put(client, adm, rita, [], ["records.export"])
    assert done.status_code == 200 and "records.export" not in done.json()["effectivePermissions"]
    rita = sign_in(client, rita.email)
    assert client.get("/admin/export/records.csv", headers=rita.auth).status_code in (403, 404)
    # A supervisor must keep the sign-in to the web app.
    assert _put(client, adm, rita, [], ["panel.access"]).status_code == 422


def test_nobody_changes_their_own_or_an_admins(client, team):
    sue, adm, sam = team
    assert _put(client, sue, sue, [], ["records.export"]).status_code == 403
    assert _put(client, adm, adm, [], []).status_code == 403
    other = staff(client, "admin", "Bo")
    assert _put(client, adm, other, [], ["records.export"]).status_code == 403
    me = client.get(f"/admin/users/{sam.id}", headers=sue.auth).json()
    assert me["permissionsLockedReason"] is None


def test_a_new_role_starts_clean(client, team):
    sue, adm, sam = team
    _put(client, sue, sam, [], ["documents.upload"])
    roles = {r["name"]: r["id"] for r in client.get("/admin/roles", headers=sue.auth).json()}
    client.put(f"/admin/users/{sam.id}/role", json={"roleId": roles["Patient"]}, headers=sue.auth)
    body = client.get(f"/admin/users/{sam.id}", headers=sue.auth).json()
    assert body["revokedPermissions"] == [] and "documents.upload" in body["effectivePermissions"]


def test_only_admins_change_supervisor_roles(client, team):
    sue, adm, sam = team
    made = client.post("/admin/roles", json={"name": "Coordinator", "kind": "supervisor",
                                              "permissions": ["panel.access"]}, headers=adm.auth).json()
    assert client.patch(f"/admin/roles/{made['id']}", json={"permissions": ["panel.access", "people.view"]},
                        headers=sue.auth).status_code == 403
    assert client.patch(f"/admin/roles/{made['id']}", json={"permissions": ["panel.access", "people.view"]},
                        headers=adm.auth).status_code == 200
    caregiver = {r["name"]: r for r in client.get("/admin/roles", headers=sue.auth).json()}["Caregiver"]
    assert client.patch(f"/admin/roles/{caregiver['id']}", json={"permissions": caregiver["permissions"]},
                        headers=sue.auth).status_code == 200


def test_history_says_what_was_removed(client, team):
    sue, adm, sam = team
    _put(client, sue, sam, [], ["documents.upload"])
    [change] = [c for c in client.get(f"/admin/users/{sam.id}", headers=sue.auth).json()["history"]
                if c["change"] == "permissions"]
    assert change["after"] == {"extra": [], "revoked": ["documents.upload"]} and change["by"]["name"] == "Sue"


def test_catalogue_says_which_app(client, team):
    sue = team[0]
    catalogue = {p["code"]: p for p in client.get("/admin/permissions", headers=sue.auth).json()}
    assert catalogue["panel.access"]["app"] == "web" and catalogue["panel.access"]["group"] == "Web app (admin panel)"
    assert catalogue["documents.upload"]["app"] == "mobile"
    assert catalogue["medicines.manage"]["app"] == "both"
