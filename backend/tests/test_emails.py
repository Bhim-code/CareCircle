"""The designed emails: both parts, escaped names, no health information, working links."""

import re
from datetime import UTC, date, datetime

from app.services import emails, mailer
from tests.helpers import sign_up


def _sent(email):
    mailer.outbox.clear()
    assert mailer.send("someone@test.example", email)
    [message] = mailer.outbox
    return message


def test_every_email_has_a_text_and_a_designed_part():
    at = datetime(2026, 11, 15, 11, 30, tzinfo=UTC)
    for email in (
        emails.missed_dose_for_caregiver("Sam", "Ana", at, "America/St_Johns"),
        emails.missed_dose_for_supervisor("Sue", "Ana", "p-1", at, "America/St_Johns", "Nobody else was told.", "Harbour Home Care"),
        emails.task_not_done("Sue", "Ana", "p-1", at, date(2026, 11, 15), "America/St_Johns", True, "Harbour Home Care"),
        emails.password_reset("Ana", "https://example.test/reset?token=abc", 30),
        emails.account_created("Sam", "Sue", "https://example.test/reset?token=abc", 72, "Harbour Home Care"),
        emails.care_invitation("Ana"),
    ):
        message = _sent(email)
        assert message.get_content_type() == "multipart/alternative"
        text, html = mailer.text_of(message), mailer.html_of(message)
        assert text.strip() and html.startswith("<!DOCTYPE html>")
        # The same words in both: the greeting is in each.
        greeting = text.splitlines()[0]
        assert greeting.replace("'", "&#x27;") in html


def test_times_are_shown_where_the_client_is():
    at = datetime(2026, 11, 15, 12, 30, tzinfo=UTC)  # 09:00 in St. John's (UTC-3:30 in November)
    email = emails.missed_dose_for_caregiver("Sam", "Ana", at, "America/St_Johns")
    assert "09:00" in email.text and "09:00, St Johns time" in email.html


def test_names_cannot_inject_html():
    email = emails.care_invitation('<a href="https://evil.test">Ana</a>')
    assert "<a href=\"https://evil.test\"" not in email.html
    assert "&lt;a href=&quot;https://evil.test&quot;&gt;" in email.html


def test_supervisor_buttons_open_the_admin_panel(monkeypatch):
    from app.core.config import get_settings
    monkeypatch.setattr(get_settings(), "admin_panel_url", "https://admin.carecircle.test/")
    at = datetime(2026, 11, 15, 11, 30, tzinfo=UTC)
    email = emails.missed_dose_for_supervisor("Sue", "Ana", "p-1", at, "UTC", "", None)
    assert 'href="https://admin.carecircle.test/#/patients/p-1/reminders"' in email.html
    assert "Open their reminders: https://admin.carecircle.test/#/patients/p-1/reminders" in email.text


def test_reset_email_link_works_from_both_parts(client):
    sign_up(client, "Ana", "patient", email="ana@test.example")
    mailer.outbox.clear()
    client.post("/auth/password-reset", json={"email": "ana@test.example"})
    message = mailer.outbox[-1]
    token_text = re.search(r"token=([\w-]+)", mailer.text_of(message)).group(1)
    token_html = re.search(r'href="[^"]*token=([\w-]+)"', mailer.html_of(message)).group(1)
    assert token_text == token_html
    html = mailer.html_of(message).lower()
    assert "medicine" not in html and "dose" not in html


# --- test addresses (the demo's @demo.carecircle.test) are never sent to ----------------


def test_addresses_at_test_domains_are_recognised():
    from app.services.mailer import is_undeliverable
    for address in ("sam@demo.carecircle.test", "a@b.example", "x@y.INVALID", "me@localhost",
                    "z@test", "w@demo.carecircle.test."):
        assert is_undeliverable(address), address
    for address in ("bhim@gmail.com", "care@harbour.ca", "a@testing.com", "b@example.com.au"):
        assert not is_undeliverable(address), address


def test_emails_to_test_addresses_are_logged_not_sent(monkeypatch):
    from app.core.config import get_settings
    from app.services import mailer
    monkeypatch.setattr(get_settings(), "smtp_host", "smtp.example.com")
    delivered: list[str] = []
    monkeypatch.setattr(mailer, "_deliver", lambda message: delivered.append(message["To"]))
    assert mailer.send_email("sam@demo.carecircle.test", "A dose was missed", "Open the app.")
    assert mailer.send_email("bhim@gmail.com", "A dose was missed", "Open the app.")
    assert delivered == ["bhim@gmail.com"]

