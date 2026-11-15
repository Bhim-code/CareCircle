"""Sending email. With no SMTP_HOST set, emails are written to the log (demo mode).

Callers must keep health information out of subjects and bodies: say "a reminder
was not confirmed", never the medicine's name.
"""

import logging
import smtplib
from email.message import EmailMessage

from app.core.config import get_settings

logger = logging.getLogger("carecircle.mail")

# Tests read this to see what would have been sent.
outbox: list[EmailMessage] = []


def send(to: str, email) -> bool:
    """Send a designed email (app/services/emails.py)."""
    return send_email(to, email.subject, email.text, email.html)


def text_of(message: EmailMessage) -> str:
    """The plain-text part of a sent email (for tests and logs)."""
    part = message.get_body(preferencelist=("plain",))
    return part.get_content() if part is not None else ""


def html_of(message: EmailMessage) -> str:
    """The designed (HTML) part of a sent email, or "" if it has none."""
    part = message.get_body(preferencelist=("html",))
    return part.get_content() if part is not None else ""


def send_email(to: str, subject: str, body: str, html: str | None = None) -> bool:
    """body is the plain text. With html, the email carries both and mail apps show the
    designed one (app/services/emails.py); the text part is for apps that cannot."""
    settings = get_settings()
    message = EmailMessage()
    message["From"] = settings.smtp_from
    message["To"] = to
    message["Subject"] = subject
    message.set_content(body)
    if html:
        message.add_alternative(html, subtype="html")

    if not settings.smtp_host:
        outbox.append(message)
        if settings.environment == "development":
            # Only in development: shows reset links so you can test without a mail server.
            logger.info("Email (not sent, no SMTP_HOST) to=%s subject=%r\n%s", to, subject, body)
        else:
            logger.info("Email (not sent, no SMTP_HOST) subject=%r", subject)
        return True

    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
            if settings.smtp_starttls:
                smtp.starttls()
            if settings.smtp_username:
                smtp.login(settings.smtp_username, settings.smtp_password)
            smtp.send_message(message)
        return True
    except (OSError, smtplib.SMTPException) as exc:
        logger.error("Email failed: %s", type(exc).__name__)
        return False
