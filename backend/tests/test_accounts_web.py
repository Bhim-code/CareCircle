"""Choosing a password on the web page, and changing a person's email."""

import re

from app.core.config import get_settings
from app.services import mailer
from tests.helpers import PASSWORD, join_company, sign_in, sign_up, staff


def _token(message) -> str:
    return re.search(r"token=([\w-]+)", mailer.text_of(message)).group(1)


def test_reset_link_opens_the_admin_panel_page_by_default(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "password_reset_url", "")
    monkeypatch.setattr(get_settings(), "admin_panel_url", "https://admin.carecircle.test/")
    sign_up(client, "Ana", "patient", email="ana@test.example")
    mailer.outbox.clear()
    client.post("/auth/password-reset", json={"email": "ana@test.example"})
    text = mailer.text_of(mailer.outbox[-1])
    assert "https://admin.carecircle.test/#/reset-password?token=" in text
    # The page sets the password through the same endpoint the app uses.
    r = client.post("/auth/password-reset/confirm",
                    json={"token": _token(mailer.outbox[-1]), "newPassword": "a-brand-new-pass-9"})
    assert r.status_code == 204
    assert client.post("/auth/sign-in", json={"email": "ana@test.example",
                                              "password": "a-brand-new-pass-9"}).status_code == 200


def test_a_set_url_still_wins(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "password_reset_url", "carecircle://reset-password")
    sign_up(client, "Ana", "patient", email="ana@test.example")
    mailer.outbox.clear()
    client.post("/auth/password-reset", json={"email": "ana@test.example"})
    assert "carecircle://reset-password?token=" in mailer.text_of(mailer.outbox[-1])


def test_new_account_email_uses_the_same_page(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "password_reset_url", "")
    sue = staff(client, "supervisor", "Sue")
    role = next(r for r in client.get("/admin/roles", headers=sue.auth).json() if r["kind"] == "caregiver")
    mailer.outbox.clear()
    assert client.post("/admin/users", json={"name": "Cal", "email": "cal@test.example", "roleId": role["id"]},
                       headers=sue.auth).status_code == 201
    assert "/#/reset-password?token=" in mailer.text_of(mailer.outbox[-1])


def test_supervisor_changes_a_caregivers_email_and_both_addresses_are_told(client, db):
    sue = staff(client, "supervisor", "Sue")
    sam = sign_up(client, "Sam", "caregiver")
    join_company(sam)
    mailer.outbox.clear()
    r = client.patch(f"/admin/users/{sam.id}", json={"email": "Sam.New@Test.Example"}, headers=sue.auth)
    assert r.status_code == 200, r.text
    assert r.json()["person"]["email"] == "sam.new@test.example"
    assert {m["To"] for m in mailer.outbox} == {sam.email, "sam.new@test.example"}
    # He signs in with the new address and the same password; the old one no longer works.
    assert sign_in(client, "sam.new@test.example").id == sam.id
    assert client.post("/auth/sign-in", json={"email": sam.email, "password": PASSWORD}).status_code == 401
    history = client.get(f"/admin/users/{sam.id}", headers=sue.auth).json()["history"]
    assert any(h["change"] == "email" and h["after"] == {"email": "sam.new@test.example"} for h in history)


def test_email_already_used_by_someone_else(client):
    sue = staff(client, "supervisor", "Sue")
    sam = sign_up(client, "Sam", "caregiver")
    ana = sign_up(client, "Ana", "patient")
    for p in (sam, ana):
        join_company(p)
    r = client.patch(f"/admin/users/{sam.id}", json={"email": ana.email}, headers=sue.auth)
    assert r.status_code == 409 and r.json()["error"]["code"] == "email_taken"


def test_only_a_manager_changes_a_supervisors_email(client):
    sue = staff(client, "supervisor", "Sue")
    rita = staff(client, "supervisor", "Rita")
    mia = staff(client, "manager", "Mia")
    assert client.patch(f"/admin/users/{rita.id}", json={"email": "rita2@test.example"},
                        headers=sue.auth).status_code == 403
    assert client.patch(f"/admin/users/{rita.id}", json={"email": "rita2@test.example"},
                        headers=mia.auth).status_code == 200


def test_needs_people_edit_and_a_valid_email(client):
    sue = staff(client, "supervisor", "Sue")
    sam = sign_up(client, "Sam", "caregiver")
    join_company(sam)
    assert client.patch(f"/admin/users/{sam.id}", json={"email": "not-an-email"}, headers=sue.auth).status_code == 422
    al = staff(client, "admin", "Al")
    client.put(f"/admin/users/{sue.id}/permissions", json={"permissions": [], "revoked": ["people.edit"]},
               headers=al.auth)
    assert client.patch(f"/admin/users/{sam.id}", json={"email": "x@test.example"}, headers=sue.auth).status_code == 403
