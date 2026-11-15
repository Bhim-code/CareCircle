"""Issue 13: background jobs."""

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import select

from app.db.models import AlertSent, Medicine, PushToken, Reminder
from app.jobs import notify, tasks
from app.services import mailer
from tests.helpers import join_company, link, sign_up, staff

PREFS = {"largerText": False, "reminderNotifications": True, "missedDoseEmail": True,
         "missedDoseCall": False}


@pytest.fixture(autouse=True)
def _clear():
    mailer.outbox.clear()
    notify.calls_made.clear()
    notify.pushes_sent.clear()


def _reminder(db, patient_id: str, minutes_ago: int, acknowledged=False) -> uuid.UUID:
    now = datetime.now(UTC)
    med = Medicine(patient_id=uuid.UUID(patient_id), name="Metformin", times=["08:00"],
                   start_date=date(2026, 1, 1), end_date=date(2026, 1, 1))
    db.add(med)
    db.flush()
    r = Reminder(patient_id=med.patient_id, medicine_id=med.id,
                 scheduled_at=now - timedelta(minutes=minutes_ago),
                 acknowledged_at=now if acknowledged else None)
    db.add(r)
    db.commit()
    return r.id


@pytest.fixture
def pair(client):
    ana = sign_up(client, "Ana", "patient", timezone="America/St_Johns")
    sam = sign_up(client, "Sam", "caregiver")
    link(client, ana, sam)
    mailer.outbox.clear()  # drop the invitation email
    return ana, sam


def _alert_emails():
    return [m for m in mailer.outbox if "missed a dose" in m["Subject"]]


def test_missed_dose_alert_sent_once(client, db, pair):
    ana, sam = pair
    _reminder(db, ana.id, minutes_ago=61)
    assert tasks.send_missed_dose_alerts(db) == 1
    assert tasks.send_missed_dose_alerts(db) == 0  # second run: nothing new
    [message] = _alert_emails()
    assert message["To"] == sam.email
    body = mailer.text_of(message)
    assert "Ana" in body and "Metformin" not in body and "Metformin" not in message["Subject"]
    assert "Ana" in mailer.html_of(message) and "Metformin" not in mailer.html_of(message)


def test_no_alert_before_10_minutes_or_after_confirming(client, db, pair):
    ana, _ = pair
    _reminder(db, ana.id, minutes_ago=9)
    _reminder(db, ana.id, minutes_ago=90, acknowledged=True)
    assert tasks.send_missed_dose_alerts(db) == 0


def test_alerts_follow_each_caregivers_choices(client, db, pair):
    ana, sam = pair
    client.put("/me/preferences", json={**PREFS, "missedDoseEmail": False, "missedDoseCall": True},
               headers=sam.auth)
    _reminder(db, ana.id, minutes_ago=70)
    assert tasks.send_missed_dose_alerts(db) == 1
    assert _alert_emails() == [] and len(notify.calls_made) == 1
    assert db.scalar(select(AlertSent.channel)) == "call"


def test_no_alert_to_unlinked_or_ended_caregivers(client, db, pair):
    ana, sam = pair
    sign_up(client, "Eve", "caregiver")
    [row] = client.get("/care-links", headers=ana.auth).json()
    client.delete(f"/care-links/{row['id']}", headers=ana.auth)
    _reminder(db, ana.id, minutes_ago=70)
    assert tasks.send_missed_dose_alerts(db) == 0


def test_failed_send_is_retried_next_run(client, db, pair, monkeypatch):
    ana, _ = pair
    _reminder(db, ana.id, minutes_ago=70)
    monkeypatch.setattr(notify, "email", lambda *a: False)
    assert tasks.send_missed_dose_alerts(db) == 0
    assert db.scalars(select(AlertSent)).all() == []
    monkeypatch.undo()
    assert tasks.send_missed_dose_alerts(db) == 1


def test_old_misses_are_not_alerted(client, db, pair):
    ana, _ = pair
    _reminder(db, ana.id, minutes_ago=60 * 13)
    assert tasks.send_missed_dose_alerts(db) == 0


def test_due_push_once_and_respects_setting(client, db, pair):
    ana, _ = pair
    client.put("/me/push-token", json={"token": "ExponentPushToken[ana]"}, headers=ana.auth)
    _reminder(db, ana.id, minutes_ago=2)
    assert tasks.send_due_notifications(db) == 1
    assert tasks.send_due_notifications(db) == 0
    [push] = notify.pushes_sent
    assert push["to"] == "ExponentPushToken[ana]" and "Metformin" not in push["body"]

    client.put("/me/preferences", json={**PREFS, "reminderNotifications": False}, headers=ana.auth)
    _reminder(db, ana.id, minutes_ago=1)
    assert tasks.send_due_notifications(db) == 0


def test_dead_push_tokens_are_removed(client, db, pair, monkeypatch):
    ana, _ = pair
    client.put("/me/push-token", json={"token": "ExponentPushToken[gone]"}, headers=ana.auth)
    monkeypatch.setattr(notify, "push", lambda tokens, *a: list(tokens))
    _reminder(db, ana.id, minutes_ago=1)
    tasks.send_due_notifications(db)
    assert db.scalars(select(PushToken)).all() == []


def test_generate_job_creates_rows_for_patients(client, db, pair):
    ana, sam = pair
    client.post("/medicines", json={"name": "M", "times": ["23:59"], "startDate": "2026-01-01"},
                headers=sam.auth)
    before = len(db.scalars(select(Reminder)).all())
    tasks.generate_reminders(db)
    assert len(db.scalars(select(Reminder)).all()) >= before
    assert tasks.generate_reminders(db) == 0  # idempotent


def test_cli_runs_one_job(client, db, pair, capsys):
    from app.jobs.__main__ import main
    ana, _ = pair
    _reminder(db, ana.id, minutes_ago=61)
    main(["once", "alerts"])
    assert capsys.readouterr().out.strip() == "alerts: 1"



# --- supervisors of company patients ------------------------------------------------

def _supervisor_alerts():
    return [m for m in mailer.outbox if "supervisor alert" in m["Subject"]]


@pytest.fixture
def company(client):
    """Ana and her caregiver Sam in Harbour Care, with supervisor Sue; Rita supervises elsewhere."""
    sue = staff(client, "supervisor", "Sue")
    rita = staff(client, "supervisor", "Rita", organization="Other Care")
    ana = sign_up(client, "Ana", "patient", timezone="America/St_Johns")
    sam = sign_up(client, "Sam", "caregiver")
    join_company(ana)
    join_company(sam)
    link(client, ana, sam)
    mailer.outbox.clear()
    return ana, sam, sue, rita


def test_supervisor_is_told_when_caregivers_did_not_get_it_confirmed(client, db, company):
    ana, sam, sue, rita = company
    _reminder(db, ana.id, minutes_ago=11)
    assert tasks.send_missed_dose_alerts(db) == 1  # caregiver only, for now
    assert [m["To"] for m in _alert_emails()] == [sam.email] and not _supervisor_alerts()
    later = datetime.now(UTC) + timedelta(minutes=5)
    assert tasks.send_missed_dose_alerts(db, now=later) == 1  # now the supervisor
    [message] = _supervisor_alerts()
    assert message["To"] == sue.email  # never Rita, from another company
    body = mailer.text_of(message)
    assert "Ana" in body and "caregivers were alerted" in body
    assert "Metformin" not in body and "Metformin" not in message["Subject"]
    assert tasks.send_missed_dose_alerts(db, now=later) == 0  # once only


def test_supervisor_is_told_at_once_when_no_caregiver_is_linked(client, db):
    sue = staff(client, "supervisor", "Sue")
    bob = sign_up(client, "Bob", "patient")
    join_company(bob)
    mailer.outbox.clear()
    _reminder(db, bob.id, minutes_ago=61)
    assert tasks.send_missed_dose_alerts(db) == 1
    [message] = _supervisor_alerts()
    assert message["To"] == sue.email and "No caregiver is linked" in mailer.text_of(message)


def test_supervisor_not_told_when_dose_confirmed_or_skipped(client, db, company):
    ana, *_ = company
    later = datetime.now(UTC) + timedelta(minutes=30)
    _reminder(db, ana.id, minutes_ago=61, acknowledged=True)
    skipped = _reminder(db, ana.id, minutes_ago=62)
    db.get(Reminder, skipped).skipped_at = datetime.now(UTC)
    db.commit()
    assert tasks.send_missed_dose_alerts(db, now=later) == 0
    assert not _supervisor_alerts()


def test_no_supervisor_alert_for_patients_outside_a_company(client, db, pair):
    staff(client, "supervisor", "Sue")
    ana, _ = pair  # Ana belongs to no company
    _reminder(db, ana.id, minutes_ago=61)
    later = datetime.now(UTC) + timedelta(minutes=30)
    tasks.send_missed_dose_alerts(db, now=later)
    assert not _supervisor_alerts()


def test_turned_off_supervisors_are_not_told(client, db):
    from app.cli import set_active
    sue = staff(client, "supervisor", "Sue")
    bob = sign_up(client, "Bob", "patient")
    join_company(bob)
    set_active(sue.email, False)
    mailer.outbox.clear()
    _reminder(db, bob.id, minutes_ago=61)
    assert tasks.send_missed_dose_alerts(db) == 0
