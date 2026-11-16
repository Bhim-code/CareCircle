"""Each company has a manager; the platform owner (admin) is above all companies."""

from app.db.models import Notification
from app.services import mailer
from tests.helpers import join_company, sign_up, staff


def _roles(client, who):
    return {r["kind"]: r for r in client.get("/admin/roles", headers=who.auth).json() if r["isSystem"]}


def _company_id(client, owner, name):
    return next(c["id"] for c in client.get("/admin/organizations", headers=owner.auth).json() if c["name"] == name)


def test_manager_has_every_permission_but_only_in_their_company(client):
    mia = staff(client, "manager", "Mia")
    staff(client, "supervisor", "Ola", organization="Bay Care")
    ana = sign_up(client, "Ana", "patient")
    join_company(ana)
    bea = sign_up(client, "Bea", "patient")
    join_company(bea, "Bay Care")
    me = client.get("/admin/me", headers=mia.auth).json()
    assert {"links.manage", "company.settings", "permissions.grant", "roles.manage"} <= set(me["permissions"])
    names = {u["name"] for u in client.get("/admin/users", headers=mia.auth).json()["items"]}
    assert "Ana" in names and "Bea" not in names and "Ola" not in names
    assert client.get(f"/admin/patients/{bea.id}", headers=mia.auth).status_code == 404
    # Platform-owner things stay with the platform owner.
    assert client.post("/admin/organizations", json={"name": "New Co"}, headers=mia.auth).status_code == 403
    r = client.patch(f"/admin/users/{ana.id}", json={"organizationId": None}, headers=mia.auth)
    assert r.status_code == 403


def test_manager_changes_a_supervisors_permissions_and_supervisors_cannot(client):
    mia = staff(client, "manager", "Mia")
    sue = staff(client, "supervisor", "Sue")
    rita = staff(client, "supervisor", "Rita")
    body = {"permissions": [], "revoked": ["links.manage"]}
    assert client.put(f"/admin/users/{rita.id}/permissions", json=body, headers=sue.auth).status_code == 403
    r = client.put(f"/admin/users/{rita.id}/permissions", json=body, headers=mia.auth)
    assert r.status_code == 200 and "links.manage" not in r.json()["effectivePermissions"]
    # Nobody changes a manager's permissions (they always have everything) or their own.
    other = staff(client, "manager", "Max")
    assert client.put(f"/admin/users/{other.id}/permissions", json=body, headers=mia.auth).status_code == 403
    assert client.put(f"/admin/users/{mia.id}/permissions", json=body, headers=mia.auth).status_code == 403


def test_only_a_manager_creates_supervisors_and_managers(client):
    mia = staff(client, "manager", "Mia")
    sue = staff(client, "supervisor", "Sue")
    roles = _roles(client, mia)
    new = {"name": "Kim", "email": "kim@test.example", "roleId": roles["supervisor"]["id"]}
    assert client.post("/admin/users", json=new, headers=sue.auth).status_code == 403
    assert client.post("/admin/users", json=new, headers=mia.auth).status_code == 201
    caregiver = {"name": "Cal", "email": "cal@test.example", "roleId": roles["caregiver"]["id"]}
    assert client.post("/admin/users", json=caregiver, headers=sue.auth).status_code == 201


def test_platform_owner_creates_a_company_and_its_first_manager(client):
    al = staff(client, "admin", "Al")
    assert client.post("/admin/organizations", json={"name": "Bay Care"}, headers=al.auth).status_code == 201
    roles = _roles(client, al)
    assert roles["admin"]["name"] == "Platform owner" and roles["manager"]["name"] == "Manager"
    new = {"name": "Mo", "email": "mo@test.example", "roleId": roles["manager"]["id"]}
    missing = client.post("/admin/users", json=new, headers=al.auth)
    assert missing.status_code == 422 and "organizationId" in missing.json()["error"]["fields"]
    r = client.post("/admin/users", json={**new, "organizationId": _company_id(client, al, "Bay Care")},
                    headers=al.auth)
    assert r.status_code == 201, r.text
    assert r.json()["person"]["role"] == "manager" and r.json()["person"]["company"]["name"] == "Bay Care"
    # The welcome email went to the new manager.
    assert mailer.outbox[-1]["To"] == "mo@test.example"


def test_the_last_manager_or_supervisor_cannot_be_turned_off(client):
    mia = staff(client, "manager", "Mia")
    sue = staff(client, "supervisor", "Sue")
    assert client.delete(f"/admin/users/{sue.id}", headers=mia.auth).status_code == 204
    al = staff(client, "admin", "Al")
    r = client.delete(f"/admin/users/{mia.id}", headers=al.auth)
    assert r.status_code == 409 and r.json()["error"]["code"] == "last_supervisor"


def test_manager_is_told_and_emailed_when_a_supervisor_changes_permissions(client, db):
    mia = staff(client, "manager", "Mia")
    sue = staff(client, "supervisor", "Sue")
    sam = sign_up(client, "Sam", "caregiver")
    join_company(sam)
    mailer.outbox.clear()
    r = client.put(f"/admin/users/{sam.id}/permissions", json={"permissions": ["tasks.plan"]}, headers=sue.auth)
    assert r.status_code == 200, r.text
    told = {(str(n.user_id), n.title) for n in db.query(Notification)}
    assert (mia.id, "Sam's permissions changed") in told
    assert (sam.id, "Your permissions changed") in told
    assert not any(user_id == sue.id for user_id, _ in told)  # not the person who made the change
    sent = {m["To"]: m for m in mailer.outbox}
    assert set(sent) == {mia.email, sam.email}
    assert sent[mia.email]["Subject"] == "CareCircle: Sam's permissions changed"
    assert "/#/notifications" in mailer.html_of(sent[mia.email])        # staff: button to the panel
    assert "Open the CareCircle app" in mailer.text_of(sent[sam.email])  # app users: the app


def test_assignments_are_emailed_and_the_manager_is_told(client, db):
    mia = staff(client, "manager", "Mia")
    sue = staff(client, "supervisor", "Sue")
    ana, sam = sign_up(client, "Ana", "patient"), sign_up(client, "Sam", "caregiver")
    for p in (ana, sam):
        join_company(p)
    mailer.outbox.clear()
    r = client.post(f"/admin/patients/{ana.id}/caregivers", json={"caregiverId": sam.id}, headers=sue.auth)
    assert r.status_code == 201
    subjects = {m["To"]: m["Subject"] for m in mailer.outbox}
    assert subjects == {sam.email: "CareCircle: You've been assigned to Ana",
                        ana.email: "CareCircle: Sam has been assigned as your caregiver",
                        mia.email: "CareCircle: Sam assigned to Ana"}
    assert db.query(Notification).filter(Notification.user_id == mia.id).count() == 1


def test_live_updates_for_a_manager_stay_in_their_company(client):
    from app.services.live import Hub
    import uuid
    hub = Hub()
    harbour, bay = uuid.uuid4(), uuid.uuid4()
    mia = hub.join(uuid.uuid4(), harbour, sees_all=False)
    hub.deliver(f"c:{bay}:people")
    hub.deliver(f"c:{harbour}:doses")
    assert mia.take() == ["doses"]
