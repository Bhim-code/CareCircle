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

# Top-level domains set aside for testing that can never receive email (RFC 2606, 6761),
# such as the demo accounts' @demo.carecircle.test. Sending to them only bounces, and many
# bounces make the mail service suspend the account, so they are logged instead.
RESERVED_DOMAINS = (".test", ".example", ".invalid", ".localhost")


def is_undeliverable(address: str) -> bool:
    """An address at a domain reserved for testing, which no mail server accepts."""
    domain = address.rpartition("@")[2].strip().rstrip(".").lower()
    return domain.endswith(RESERVED_DOMAINS) or domain in {d[1:] for d in RESERVED_DOMAINS}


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

    if is_undeliverable(to):
        logger.info("Email not sent: %s is a test address that cannot receive email", to)
        return True
    try:
        _deliver(message)
        return True
    except (OSError, smtplib.SMTPException) as exc:
        logger.error("Email failed: %s", type(exc).__name__)
        return False


def _deliver(message: EmailMessage) -> None:
    settings = get_settings()
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
        if settings.smtp_starttls:
            smtp.starttls()
        if settings.smtp_username:
            smtp.login(settings.smtp_username, settings.smtp_password)
        smtp.send_message(message)


def send_test(to: str, email) -> str | None:
    """Send now, for the admin panel's Email page. Returns None when it was sent (or, with no
    SMTP_HOST, written to the log), else what went wrong in plain words. Never the password."""
    settings = get_settings()
    if not settings.smtp_host:
        send(to, email)
        return None
    message = EmailMessage()
    message["From"] = settings.smtp_from
    message["To"] = to
    message["Subject"] = email.subject
    message.set_content(email.text)
    message.add_alternative(email.html, subtype="html")
    try:
        _deliver(message)
        return None
    except smtplib.SMTPAuthenticationError:
        return ("The mail server did not accept SMTP_USERNAME and SMTP_PASSWORD. For Gmail, use an App "
                "Password (16 letters, no spaces), not the normal password.")
    except smtplib.SMTPSenderRefused:
        return "The mail server refused SMTP_FROM. For Gmail, it must be the same address as SMTP_USERNAME."
    except smtplib.SMTPRecipientsRefused:
        return f"The mail server refused to send to {to}."
    except (smtplib.SMTPConnectError, smtplib.SMTPServerDisconnected, OSError):
        return (f"Could not reach {settings.smtp_host} on port {settings.smtp_port}. Check SMTP_HOST, "
                "SMTP_PORT and the internet connection.")
    except smtplib.SMTPException as exc:
        return f"The mail server answered with an error ({type(exc).__name__})."
