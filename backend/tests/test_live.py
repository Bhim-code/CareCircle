"""Live updates over a WebSocket: the bell rings and pages refresh without reloading."""

import time
import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from starlette.websockets import WebSocketDisconnect

from app.db.models import AlertSent, Medicine, Notification, Reminder
from app.jobs import tasks as jobs
from app.services.live import MAX_SOCKETS_PER_PERSON
from tests.helpers import join_company, link, sign_up, staff
from tests.test_entries import entry


@pytest.fixture
def live_client(client):
    with client:  # runs start-up, which starts the LISTEN thread
        assert client.app.state.listener.listening.wait(5)
        yield client


def _open(client, person):
    ws = client.websocket_connect("/notifications/live")
    socket = ws.__enter__()
    socket.send_json({"token": person.access_token})
    assert socket.receive_json() == {"type": "ready"}
    return ws, socket


def _next(socket, timeout=5.0):
    """The next message that is not a ping (the test client has no receive timeout)."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        message = socket.receive_json()
        if message["type"] != "ping":
            return message
    raise AssertionError("nothing arrived")


def _topics_until(socket, wanted, limit=5):
    """Every topic announced until `wanted` arrives. One save can announce several topics,
    and they may come in one message or a few, depending on timing."""
    seen: set[str] = set()
    for _ in range(limit):
        seen.update(_next(socket)["topics"])
        if wanted in seen:
            return seen
    raise AssertionError(f"{wanted!r} did not arrive; got {sorted(seen)}")


def test_a_socket_without_a_valid_token_is_closed(live_client):
    with live_client.websocket_connect("/notifications/live") as socket:
        socket.send_json({"token": "not-a-token"})
        with pytest.raises(WebSocketDisconnect) as closed:
            socket.receive_json()
    assert closed.value.code == 4401


def test_permission_change_rings_the_persons_bell_at_once(live_client, db):
    sup = staff(live_client, "supervisor", "Sue")
    sam = sign_up(live_client, "Sam", "caregiver")
    join_company(sam)
    ws, socket = _open(live_client, sam)
    try:
        r = live_client.put(f"/admin/users/{sam.id}/permissions",
                            json={"permissions": ["tasks.plan"]}, headers=sup.auth)
        assert r.status_code == 200, r.text
        assert "notification" in _topics_until(socket, "notification")
    finally:
        ws.__exit__(None, None, None)


def test_a_confirmed_dose_refreshes_the_companys_pages_not_others(live_client, db):
    sup = staff(live_client, "supervisor", "Sue")
    other = staff(live_client, "supervisor", "Ola", organization="Bay Care")
    adm = staff(live_client, "admin", "Al")
    ana = sign_up(live_client, "Ana", "patient")
    join_company(ana)
    med = Medicine(patient_id=uuid.UUID(ana.id), name="Metformin", times=["08:00"],
                   start_date=date(2026, 1, 1), end_date=date(2026, 1, 1))
    db.add(med)
    db.flush()
    reminder = Reminder(patient_id=med.patient_id, medicine_id=med.id,
                        scheduled_at=datetime.now(UTC) - timedelta(minutes=1))
    db.add(reminder)
    db.commit()
    sockets = [_open(live_client, p) for p in (sup, other, adm)]
    try:
        assert live_client.post(f"/reminders/{reminder.id}/acknowledge", headers=ana.auth).status_code == 204
        assert "doses" in _topics_until(sockets[0][1], "doses")  # her company
        assert "doses" in _topics_until(sockets[2][1], "doses")  # admins see all
        # Another company heard nothing.
        feeds = live_client.app.state.hub._feeds
        assert [f.pending for f in feeds if str(f.user_id) == other.id] == [set()]
    finally:
        for ws, _ in sockets:
            ws.__exit__(None, None, None)


def test_missed_dose_goes_on_supervisors_bell_once_and_rings_it(live_client, db):
    sup = staff(live_client, "supervisor", "Sue")
    ana = sign_up(live_client, "Ana", "patient")
    join_company(ana)
    med = Medicine(patient_id=uuid.UUID(ana.id), name="Metformin", times=["08:00"],
                   start_date=date(2026, 1, 1), end_date=date(2026, 1, 1))
    db.add(med)
    db.flush()
    db.add(Reminder(patient_id=med.patient_id, medicine_id=med.id,
                    scheduled_at=datetime.now(UTC) - timedelta(hours=1)))
    db.commit()
    ws, socket = _open(live_client, sup)
    try:
        jobs.send_missed_dose_alerts(db)
        assert "notification" in _topics_until(socket, "notification")
        jobs.send_missed_dose_alerts(db)  # a second run adds nothing
    finally:
        ws.__exit__(None, None, None)
    notes = db.query(Notification).filter(Notification.kind == "dose.missed").all()
    assert len(notes) == 1 and notes[0].title == "Ana missed a dose"
    assert str(notes[0].about_user_id) == ana.id
    assert db.query(AlertSent).filter(AlertSent.channel == "panel").count() == 1
    body = live_client.get("/notifications", headers=sup.auth).json()
    assert body["unread"] == 1


def test_one_person_cannot_hold_too_many_sockets(live_client):
    sup = staff(live_client, "supervisor", "Sue")
    opened = [_open(live_client, sup) for _ in range(MAX_SOCKETS_PER_PERSON)]
    try:
        with live_client.websocket_connect("/notifications/live") as socket:
            socket.send_json({"token": sup.access_token})
            with pytest.raises(WebSocketDisconnect) as closed:
                socket.receive_json()
        assert closed.value.code == 4429
    finally:
        for ws, _ in opened:
            ws.__exit__(None, None, None)


def test_hub_sends_company_news_to_that_company_and_admins_only():
    from app.services.live import Hub
    hub = Hub()
    a, b = uuid.uuid4(), uuid.uuid4()
    sue, ola, al = (hub.join(uuid.uuid4(), a, False), hub.join(uuid.uuid4(), b, False),
                    hub.join(uuid.uuid4(), None, True))
    hub.deliver(f"c:{a}:tasks")
    hub.deliver("c:-:people")  # someone without a company signed up: admins only
    hub.deliver(f"u:{ola.user_id}")
    hub.deliver(f"c:{a}:nonsense")
    hub.deliver("c:*:roles")  # roles are shared: everyone
    assert sue.take() == ["roles", "tasks"]
    assert ola.take() == ["notification", "roles"]
    assert al.take() == ["people", "roles", "tasks"]


def test_signing_out_closes_the_socket(live_client, monkeypatch):
    from app.api.routes import notifications as routes
    monkeypatch.setattr(routes, "PING_SECONDS", 0.2)
    sup = staff(live_client, "supervisor", "Sue")
    with live_client.websocket_connect("/notifications/live") as socket:
        socket.send_json({"token": sup.access_token})
        assert socket.receive_json() == {"type": "ready"}
        assert socket.receive_json() == {"type": "ping"}  # still signed in
        assert live_client.post("/auth/sign-out", json={"refreshToken": sup.refresh_token},
                                headers=sup.auth).status_code == 204
        with pytest.raises(WebSocketDisconnect) as closed:
            while True:
                socket.receive_json()
    assert closed.value.code == 4401


def _quiet(client, person):
    """True if nothing is waiting for this person's sockets."""
    return all(not f.pending for f in client.app.state.hub._feeds if str(f.user_id) == person.id)


def test_saved_changes_are_announced_automatically_and_looking_is_not(live_client, db):
    sup = staff(live_client, "supervisor", "Sue")
    ana = sign_up(live_client, "Ana", "patient")
    sam = sign_up(live_client, "Sam", "caregiver")
    for person in (ana, sam):
        join_company(person)
    link(live_client, ana, sam)
    ws, socket = _open(live_client, sup)
    try:
        # Opening pages writes only the access log: nothing is announced.
        assert live_client.get(f"/admin/patients/{ana.id}", headers=sup.auth).status_code == 200
        assert live_client.get(f"/admin/patients/{ana.id}/entries", headers=sup.auth).status_code == 200
        time.sleep(0.4)
        assert _quiet(live_client, sup)
        # A caregiver writes a record in the app: the patient's Records page refreshes.
        assert live_client.post("/entries", json={**entry("behavioural"), "patientId": ana.id},
                                headers=sam.auth).status_code == 201
        assert "records" in _topics_until(socket, "records")
        # A supervisor switches a caregiver off: People refreshes.
        assert live_client.delete(f"/admin/users/{sam.id}", headers=sup.auth).status_code == 204
        assert "people" in _topics_until(socket, "people")
    finally:
        ws.__exit__(None, None, None)


def test_role_changes_reach_every_company_and_read_all_reaches_other_tabs(live_client, db):
    sue = staff(live_client, "supervisor", "Sue")
    ola = staff(live_client, "supervisor", "Ola", organization="Bay Care")
    adm = staff(live_client, "admin", "Al")
    caregiver_role = next(r for r in live_client.get("/admin/roles", headers=adm.auth).json()
                          if r["kind"] == "caregiver")
    a, b = _open(live_client, sue), _open(live_client, ola)
    try:
        r = live_client.patch(f"/admin/roles/{caregiver_role['id']}",
                              json={"permissions": caregiver_role["permissions"] + ["tasks.plan"]}, headers=adm.auth)
        assert r.status_code == 200, r.text
        assert "roles" in _topics_until(a[1], "roles") and "roles" in _topics_until(b[1], "roles")
        assert live_client.post("/notifications/read-all", headers=sue.auth).status_code == 204
        assert "notification" in _topics_until(a[1], "notification")
    finally:
        for ws, _ in (a, b):
            ws.__exit__(None, None, None)


# --- a client's and a caregiver's app: their own people's news only -------------------


def test_hub_gives_clients_and_caregivers_only_their_own_peoples_news():
    from app.services.live import Hub
    hub = Hub()
    company, ana, bob = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    sue = hub.join(uuid.uuid4(), company, False)  # staff: company news, as before
    ana_app = hub.join(ana, company, False, staff=False, follows=frozenset({ana}))
    sam_app = hub.join(uuid.uuid4(), company, False, staff=False, follows=frozenset({ana, bob}))
    loner = hub.join(uuid.uuid4(), None, False, staff=False, follows=frozenset())
    hub.deliver(f"c:{company}:doses")   # the company's news: staff only
    hub.deliver(f"p:{bob}:doses")       # Bob's own: his caregiver, not Ana
    hub.deliver(f"p:{ana}:records")
    hub.deliver(f"c:{company}:company")  # shared settings: everyone in the company
    hub.deliver("c:*:roles")             # roles: everyone
    hub.deliver(f"p:{ana}:nonsense")
    assert sue.take() == ["company", "doses", "roles"]
    assert ana_app.take() == ["company", "records", "roles"]
    assert sam_app.take() == ["company", "doses", "records", "roles"]
    assert loner.take() == ["roles"]


@pytest.fixture
def pushes(monkeypatch):
    """Every (person, topic) handed to a socket, even if the socket sent and cleared it already."""
    from app.services import live
    seen: list[tuple[str, str]] = []
    original = live.Feed.push

    def record(self, topic):
        seen.append((str(self.user_id), topic))
        original(self, topic)

    monkeypatch.setattr(live.Feed, "push", record)
    return seen


def _add_medicine(db, patient) -> None:
    db.add(Medicine(patient_id=uuid.UUID(patient.id), name="Metformin", times=["08:00"],
                    start_date=date(2026, 1, 1), end_date=date(2026, 1, 1)))
    db.commit()


def test_a_client_without_a_company_hears_about_their_own_new_medicine(live_client, db):
    ana = sign_up(live_client, "Ana", "patient")  # no company
    ws, socket = _open(live_client, ana)
    try:
        _add_medicine(db, ana)
        assert "doses" in _topics_until(socket, "doses")
    finally:
        ws.__exit__(None, None, None)


def test_a_clients_phone_is_not_woken_by_another_clients_doses(live_client, db, pushes):
    staff(live_client, "supervisor", "Sue")  # makes the company
    ana, bob = sign_up(live_client, "Ana", "patient"), sign_up(live_client, "Bob", "patient")
    for person in (ana, bob):
        join_company(person)
    a, b = _open(live_client, ana), _open(live_client, bob)
    try:
        _add_medicine(db, bob)
        assert "doses" in _topics_until(b[1], "doses")
        time.sleep(0.3)
        assert (ana.id, "doses") not in pushes
        _add_medicine(db, ana)
        assert "doses" in _topics_until(a[1], "doses")
    finally:
        for ws, _ in (a, b):
            ws.__exit__(None, None, None)


def test_a_caregiver_follows_their_clients_and_picks_up_new_links(live_client, db, pushes):
    sup = staff(live_client, "supervisor", "Sue")
    ana, bob = sign_up(live_client, "Ana", "patient"), sign_up(live_client, "Bob", "patient")
    sam, kim = sign_up(live_client, "Sam", "caregiver"), sign_up(live_client, "Kim", "caregiver")
    for person in (ana, bob, sam, kim):
        join_company(person)
    link(live_client, ana, sam)
    s, k = _open(live_client, sam), _open(live_client, kim)
    try:
        _add_medicine(db, ana)
        assert "doses" in _topics_until(s[1], "doses")  # linked
        time.sleep(0.3)
        assert (kim.id, "doses") not in pushes          # not linked
        # Kim is linked to Bob while her app is open: it follows Bob from now on.
        r = live_client.post(f"/admin/patients/{bob.id}/caregivers",
                             json={"caregiverIds": [kim.id]}, headers=sup.auth)
        assert r.status_code == 201, r.text
        assert "people" in _topics_until(k[1], "people")
        _add_medicine(db, bob)
        assert "doses" in _topics_until(k[1], "doses")
        # Unlinked again: Bob's news stops reaching her.
        r = live_client.delete(f"/admin/patients/{bob.id}/caregivers/{kim.id}", headers=sup.auth)
        assert r.status_code == 204, r.text
        assert "people" in _topics_until(k[1], "people")
        time.sleep(0.3)
        pushes.clear()
        _add_medicine(db, bob)
        time.sleep(0.4)
        assert (kim.id, "doses") not in pushes
    finally:
        for ws, _ in (s, k):
            ws.__exit__(None, None, None)
