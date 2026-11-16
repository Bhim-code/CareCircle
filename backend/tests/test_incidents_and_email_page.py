"""Incident records alert the people who run the company; the platform owner's Email page."""

import smtplib
from datetime import UTC, datetime, timedelta

from app.core.config import get_settings
from app.db.models import Notification
from app.services import mailer
from tests.helpers import join_company, link, sign_up, staff


def _incident(client, who, patient, severity="serious", title="Fell in the bathroom"):
    return client.post("/entries", headers=who.auth, json={
        "kind": "incident", "title": title, "severity": severity, "patientId": patient.id,
        "occurredAt": (datetime.now(UTC) - timedelta(minutes=5)).isoformat()})


def test_incident_alerts_supervisors_and_managers_without_saying_what_happened(client, db):
    sue = staff(client, "supervisor", "Sue")
    mia = staff(client, "manager", "Mia")
    ana, sam = sign_up(client, "Ana", "patient"), sign_up(client, "Sam", "caregiver")
    for p in (ana, sam):
        join_company(p)
    link(client, ana, sam)
    mailer.outbox.clear()
    r = _incident(client, sam, ana)
    assert r.status_code == 201, r.text
    notes = db.query(Notification).filter(Notification.kind == "record.incident").all()
    assert {str(n.user_id) for n in notes} == {sue.id, mia.id}
    assert notes[0].title == "Incident recorded for Ana"
    assert "Sam recorded a serious incident for Ana" in notes[0].body
    sent = {m["To"]: m for m in mailer.outbox}
    assert set(sent) == {sue.email, mia.email}
    for message in sent.values():  # what happened stays in the record
        assert "bathroom" not in mailer.text_of(message).lower()
        assert "bathroom" not in mailer.html_of(message).lower()
        assert "bathroom" not in message["Subject"].lower()


def test_other_record_kinds_alert_nobody(client, db):
    staff(client, "supervisor", "Sue")
    ana, sam = sign_up(client, "Ana", "patient"), sign_up(client, "Sam", "caregiver")
    for p in (ana, sam):
        join_company(p)
    link(client, ana, sam)
    r = client.post("/entries", headers=sam.auth, json={
        "kind": "behavioural", "title": "Afternoon", "mood": "calm", "patientId": ana.id,
        "occurredAt": (datetime.now(UTC) - timedelta(minutes=5)).isoformat()})
    assert r.status_code == 201, r.text
    assert db.query(Notification).filter(Notification.kind == "record.incident").count() == 0


def test_without_a_company_the_patients_other_caregivers_are_told(client, db):
    ana = sign_up(client, "Ana", "patient")
    sam, kim = sign_up(client, "Sam", "caregiver"), sign_up(client, "Kim", "caregiver")
    link(client, ana, sam)
    link(client, ana, kim)
    assert _incident(client, sam, ana, severity="minor").status_code == 201
    told = [(str(n.user_id), n.body) for n in db.query(Notification)]
    assert [t[0] for t in told] == [kim.id]  # not the author
    assert "a minor incident" in told[0][1]


def test_email_page_is_for_the_platform_owner_and_never_shows_the_password(client, monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "smtp_host", "smtp.gmail.com")
    monkeypatch.setattr(s, "smtp_username", "carecirclealerts@gmail.com")
    monkeypatch.setattr(s, "smtp_password", "abcdefghijklmnop")
    al = staff(client, "admin", "Al")
    mia = staff(client, "manager", "Mia")
    assert client.get("/admin/email", headers=mia.auth).status_code == 403
    r = client.get("/admin/email", headers=al.auth)
    assert r.status_code == 200
    body = r.json()
    assert body["configured"] is True and body["passwordSet"] is True
    assert body["username"] == "carecirclealerts@gmail.com"
    assert "abcdefghijklmnop" not in r.text


def test_test_email_goes_to_me_and_reports_a_wrong_password(client, monkeypatch):
    al = staff(client, "admin", "Al")
    # No SMTP_HOST: written to the log, which counts as sent.
    mailer.outbox.clear()
    r = client.post("/admin/email/test", headers=al.auth)
    assert r.json() == {"sent": True, "to": al.email, "problem": None}
    assert mailer.outbox[-1]["Subject"] == "CareCircle test email"

    class Refuses:
        def __init__(self, *a, **k): pass
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def starttls(self): pass
        def login(self, *a): raise smtplib.SMTPAuthenticationError(535, b"bad")
        def send_message(self, *a): raise AssertionError("must not send")

    monkeypatch.setattr(get_settings(), "smtp_host", "smtp.gmail.com")
    monkeypatch.setattr(get_settings(), "smtp_username", "carecirclealerts@gmail.com")
    monkeypatch.setattr(smtplib, "SMTP", Refuses)
    r = client.post("/admin/email/test", headers=al.auth)
    assert r.json()["sent"] is False and "App Password" in r.json()["problem"]

    class Unreachable(Refuses):
        def __init__(self, *a, **k): raise OSError("no route")

    monkeypatch.setattr(smtplib, "SMTP", Unreachable)
    r = client.post("/admin/email/test", headers=al.auth)
    assert r.json()["sent"] is False and "Could not reach smtp.gmail.com" in r.json()["problem"]
