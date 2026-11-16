"""Signatures, doses given by caregivers, and shift notes."""

import uuid
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.db.models import Medicine, Reminder, ShiftNote, User
from app.services import shift_notes as sn
from app.services import signatures
from tests.helpers import join_company, link, sign_up, staff


def _team(client, *people):
    """People in Harbour Care; caregivers linked to the first patient."""
    from sqlalchemy import select
    from sqlalchemy.orm import Session

    from app.cli import create_org
    from app.db.models import Organization
    from app.db.session import get_engine
    with Session(get_engine()) as db:
        if db.scalar(select(Organization.id).where(Organization.name == "Harbour Care")) is None:
            create_org("Harbour Care")
    made = [sign_up(client, name, role) for name, role in people]
    for p in made:
        join_company(p)
    patient = next(p for p in made if p.role == "patient")
    for p in made:
        if p.role == "caregiver":
            link(client, patient, p)
    return made


def _sign(client, person, initials, signature="Signed"):
    return client.put("/me/signature", json={"initials": initials, "signature": signature}, headers=person.auth)


# --- initials and signatures ---------------------------------------------------------

def test_initials_suggestions_stay_unique_in_a_company():
    assert signatures.suggest("Urmila Khadka", set()) == "UK"
    assert signatures.suggest("Sam Rivera", {"SR"}) == "SRI"
    assert signatures.suggest("Sam Rivera", {"SR", "SRI"}) == "SRV"
    assert signatures.suggest("Cher", set()) == "CH"
    assert signatures.suggest("José Ñúñez", set()) == "JN"


def test_signature_is_set_once_and_initials_are_unique(client):
    sue = staff(client, "supervisor", "Sue")
    sara, sam, bob = _team(client, ("Sara Rai", "caregiver"), ("Sam Rivera", "caregiver"), ("Bob", "patient"))
    assert client.get("/me/signature", headers=sara.auth).json() == {
        "initials": "SR", "signature": None, "locked": False, "setAt": None}
    assert _sign(client, sara, "sr", "Sara Rai").status_code == 200
    # Sam's suggestion skips the taken SR.
    assert client.get("/me/signature", headers=sam.auth).json()["initials"] == "SRI"
    taken = _sign(client, sam, "SR")
    assert taken.status_code == 409 and taken.json()["error"]["code"] == "initials_taken"
    assert "SRI" in taken.json()["error"]["fields"]["initials"]
    assert _sign(client, sam, "SRI", "Sam R.").status_code == 200
    again = _sign(client, sam, "SAM", "Sammy")
    assert again.status_code == 409 and again.json()["error"]["code"] == "signature_locked"
    # The supervisor can change it; Sam is told.
    r = client.put(f"/admin/users/{sam.id}/signature", json={"initials": "SAR", "signature": "Sam Rivera"},
                   headers=sue.auth)
    assert r.status_code == 200 and r.json()["initials"] == "SAR" and r.json()["locked"]
    bell = client.get("/notifications", headers=sam.auth).json()
    assert any(n["title"] == "Your signature was changed" for n in bell["items"])
    # Nobody changes their own; caregivers cannot change anyone's.
    assert client.put(f"/admin/users/{sue.id}/signature", json={"initials": "SS", "signature": "Sue"},
                      headers=sue.auth).status_code == 403
    assert client.put(f"/admin/users/{sara.id}/signature", json={"initials": "XX", "signature": "Sara"},
                      headers=sam.auth).status_code == 403


# --- doses -----------------------------------------------------------------------

def _dose(db, patient, minutes_ago=5):
    med = Medicine(patient_id=uuid.UUID(patient.id), name="Metformin 500 mg", times=["08:00"],
                   start_date=date(2026, 1, 1))
    db.add(med)
    db.flush()
    r = Reminder(patient_id=med.patient_id, medicine_id=med.id,
                 scheduled_at=datetime.now(UTC) - timedelta(minutes=minutes_ago))
    db.add(r)
    db.commit()
    return r


def test_caregiver_gives_or_records_a_refused_dose(client, db):
    urmila, bob, other = _team(client, ("Urmila Khadka", "caregiver"), ("Bob", "patient"), ("Ola", "caregiver"))
    dose = _dose(db, bob)
    # A signature is needed first.
    r = client.post(f"/reminders/{dose.id}/give", headers=urmila.auth)
    assert r.status_code == 409 and r.json()["error"]["code"] == "signature_needed"
    _sign(client, urmila, "UK", "U. Khadka")
    assert client.post(f"/reminders/{dose.id}/give", headers=urmila.auth).status_code == 204
    db.refresh(dose)
    assert dose.acknowledged_at is not None and str(dose.given_by) == urmila.id
    assert client.post(f"/reminders/{dose.id}/refuse", json={"reason": "Spat it out"},
                       headers=urmila.auth).status_code == 409
    second = _dose(db, bob)
    assert client.post(f"/reminders/{second.id}/refuse", json={"reason": "Said he felt sick"},
                       headers=urmila.auth).status_code == 204
    db.refresh(second)
    assert second.skip_reason == "Refused: Said he felt sick" and str(second.skipped_by) == urmila.id
    # The patient cannot use these; a caregiver not linked gets 404.
    stranger = sign_up(client, "Nina", "caregiver")
    join_company(stranger)
    _sign(client, stranger, "NI", "Nina")
    assert client.post(f"/reminders/{second.id}/give", headers=stranger.auth).status_code == 404
    assert client.post(f"/reminders/{second.id}/give", headers=bob.auth).status_code == 403


def test_doses_not_due_yet_cannot_be_given(client, db):
    urmila, bob = _team(client, ("Urmila Khadka", "caregiver"), ("Bob", "patient"))
    _sign(client, urmila, "UK", "U. Khadka")
    later = _dose(db, bob, minutes_ago=-120)
    assert client.post(f"/reminders/{later.id}/give", headers=urmila.auth).status_code == 422


# --- shift notes -----------------------------------------------------------------------

def test_shift_bounds_and_labels():
    night = sn.Shift(time(23), time(7))
    start, end = sn.bounds(date(2026, 10, 1), night, ZoneInfo("UTC"))
    assert (start.day, end.day, end.hour) == (1, 2, 7)
    assert night.label == "11 pm to 7 am"
    assert sn.Shift(time(7, 30), time(15)).label == "7:30 am to 3 pm"


def test_write_a_shift_note_with_handover(client, db):
    sue = staff(client, "supervisor", "Sue")
    urmila, sam, bob = _team(client, ("Urmila Khadka", "caregiver"), ("Sam Rivera", "caregiver"), ("Bob", "patient"))
    hand = client.get(f"/patients/{bob.id}/shift-notes/handover", headers=urmila.auth).json()
    assert [s["label"] for s in hand["shifts"]] == ["7 am to 3 pm", "3 pm to 11 pm", "11 pm to 7 am"]
    assert hand["lastNote"] is None
    current = hand["currentShift"]["start"]
    body = {"shiftStart": current, "text": "Cheerful at breakfast, ate everything.", "mood": "settled"}
    r = client.post(f"/patients/{bob.id}/shift-notes", json=body, headers=urmila.auth)
    assert r.status_code == 409 and r.json()["error"]["code"] == "signature_needed"
    _sign(client, urmila, "UK", "U. Khadka")
    r = client.post(f"/patients/{bob.id}/shift-notes", json=body, headers=urmila.auth)
    assert r.status_code == 201, r.text
    note = r.json()
    assert note["initials"] == "UK" and note["signature"] == "U. Khadka" and note["late"] is False
    assert note["day"] == hand["currentDay"] and note["writtenBy"]["name"] == "Urmila Khadka"
    # The next caregiver sees it at handover.
    hand = client.get(f"/patients/{bob.id}/shift-notes/handover", headers=sam.auth).json()
    assert hand["lastNote"]["text"] == "Cheerful at breakfast, ate everything."
    assert len(hand["thisShift"]) == 1
    # Not a company shift, a future day, or a patient: refused.
    assert client.post(f"/patients/{bob.id}/shift-notes", json={**body, "shiftStart": "09:00"},
                       headers=urmila.auth).status_code == 422
    tomorrow = (date.fromisoformat(hand["currentDay"]) + timedelta(days=2)).isoformat()
    assert client.post(f"/patients/{bob.id}/shift-notes", json={**body, "day": tomorrow},
                       headers=urmila.auth).status_code == 422
    assert client.post(f"/patients/{bob.id}/shift-notes", json=body, headers=bob.auth).status_code in (403, 404)
    # The caregiver lists them; the supervisor too, by month.
    assert len(client.get(f"/patients/{bob.id}/shift-notes", headers=sam.auth).json()) == 1
    month = hand["currentDay"][:7]
    page = client.get(f"/admin/patients/{bob.id}/shift-notes?month={month}", headers=sue.auth).json()
    assert len(page["notes"]) == 1


def test_supervisor_corrects_a_note_and_the_original_is_kept(client, db):
    sue = staff(client, "supervisor", "Sue")
    urmila, bob = _team(client, ("Urmila Khadka", "caregiver"), ("Bob", "patient"))
    _sign(client, urmila, "UK", "U. Khadka")
    current = client.get(f"/patients/{bob.id}/shift-notes/handover", headers=urmila.auth).json()["currentShift"]
    note = client.post(f"/patients/{bob.id}/shift-notes", json={"shiftStart": current["start"],
                       "text": "Woke at 2:30 am."}, headers=urmila.auth).json()
    r = client.patch(f"/admin/shift-notes/{note['id']}", json={"text": "Woke at 2:15 am.",
                     "reason": "Checked against the door alarm log."}, headers=sue.auth)
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["text"] == "Woke at 2:15 am." and out["originalText"] == "Woke at 2:30 am."
    assert out["correctedBy"]["name"] == "Sue" and out["correctionReason"] == "Checked against the door alarm log."
    assert any(n["title"] == "Your shift note was corrected"
               for n in client.get("/notifications", headers=urmila.auth).json()["items"])
    # A second correction keeps the caregiver's own first words.
    r = client.patch(f"/admin/shift-notes/{note['id']}", json={"text": "Woke at 2:10 am.", "reason": "Again."},
                     headers=sue.auth)
    assert r.json()["originalText"] == "Woke at 2:30 am."
    # Caregivers cannot correct.
    assert client.patch(f"/admin/shift-notes/{note['id']}", json={"text": "x", "reason": "y"},
                        headers=urmila.auth).status_code == 403


def test_late_and_missing_shifts(client, db):
    urmila, bob = _team(client, ("Urmila Khadka", "caregiver"), ("Bob", "patient"))
    patient = db.get(User, uuid.UUID(bob.id))
    patient.created_at = datetime(2026, 10, 1, tzinfo=UTC)
    db.add(ShiftNote(patient_id=patient.id, day=date(2026, 10, 1), shift_start=time(7), shift_end=time(15),
                     text="Fine.", written_by=uuid.UUID(urmila.id), signed_initials="UK", signed_signature="U. K",
                     written_at=datetime(2026, 10, 1, 18, 0, tzinfo=UTC)))
    db.commit()
    notes = sn.notes_between(db, patient.id, date(2026, 10, 1), date(2026, 10, 1))
    assert sn.is_late(notes[0], ZoneInfo("UTC"))  # 3 hours after 15:00
    missing = sn.missing_shifts(db, patient, date(2026, 10, 1), date(2026, 10, 1), notes)
    assert [(d.day, s.label) for d, s in missing] == [(1, "3 pm to 11 pm"), (1, "11 pm to 7 am")]


def test_company_shifts_can_be_changed(client):
    mia = staff(client, "manager", "Mia")
    company = client.get("/admin/organizations", headers=mia.auth).json()[0]
    r = client.patch(f"/admin/organizations/{company['id']}", headers=mia.auth,
                     json={"shifts": [{"start": "19:00", "end": "07:00"}, {"start": "07:00", "end": "19:00"}]})
    assert r.status_code == 200, r.text
    assert r.json()["shifts"] == [{"start": "07:00", "end": "19:00"}, {"start": "19:00", "end": "07:00"}]
    bad = client.patch(f"/admin/organizations/{company['id']}", headers=mia.auth,
                       json={"shifts": [{"start": "07:00", "end": "07:00"}]})
    assert bad.status_code == 422


# --- exports -----------------------------------------------------------------------------

def test_exports_for_a_month_and_a_year(client, db):
    sue = staff(client, "supervisor", "Sue")
    urmila, bob = _team(client, ("Urmila Khadka", "caregiver"), ("Bob Fisher", "patient"))
    _sign(client, urmila, "UK", "U. Khadka")
    dose = _dose(db, bob, minutes_ago=30)
    client.post(f"/reminders/{dose.id}/give", headers=urmila.auth)
    current = client.get(f"/patients/{bob.id}/shift-notes/handover", headers=urmila.auth).json()
    client.post(f"/patients/{bob.id}/shift-notes", json={"shiftStart": current["currentShift"]["start"],
                "text": "=cmd|' /C calc'!A0 settled"}, headers=urmila.auth)
    month = current["currentDay"][:7]
    for report in ("medication", "tasks", "shift-notes"):
        for period in (month, month[:4]):
            r = client.get(f"/admin/patients/{bob.id}/exports/{report}?period={period}", headers=sue.auth)
            assert r.status_code == 200, (report, period, r.text)
            assert r.content.startswith(b"%PDF") and r.headers["content-type"] == "application/pdf"
            assert f"-{period}.pdf" in r.headers["content-disposition"]
            c = client.get(f"/admin/patients/{bob.id}/exports/{report}?period={period}&format=csv", headers=sue.auth)
            assert c.status_code == 200 and c.text.startswith("﻿")
    rows = client.get(f"/admin/patients/{bob.id}/exports/medication?period={month}&format=csv", headers=sue.auth).text
    assert ",UK,UK,Urmila Khadka," in rows
    notes = client.get(f"/admin/patients/{bob.id}/exports/shift-notes?period={month}&format=csv", headers=sue.auth).text
    assert "'=cmd" in notes  # never a formula in Excel
    # Each export is in the access log; caregivers and other companies cannot export.
    log = client.get("/admin/access-log?pageSize=100", headers=sue.auth).json()["items"]
    assert {"export.medication", "export.tasks", "export.shift-notes"} <= {e["action"] for e in log}
    assert client.get(f"/admin/patients/{bob.id}/exports/tasks?period={month}", headers=urmila.auth).status_code == 403
    ola = staff(client, "supervisor", "Ola", organization="Bay Care")
    assert client.get(f"/admin/patients/{bob.id}/exports/tasks?period={month}", headers=ola.auth).status_code == 404
    assert client.get(f"/admin/patients/{bob.id}/exports/tasks?period=2026-13", headers=sue.auth).status_code == 422
