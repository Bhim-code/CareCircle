"""What CareCircle's emails say and look like.

Every email has a plain-text part and an HTML part built from the same pieces, so it reads
the same in any mail app. One layout for all of them (render()): an ordinary letter, not a
card. One function per email below it.

Rules for every email:
- No health information: never a medicine's or a care task's name, only a person and a time.
- Everything a person typed (names) is escaped before it goes into the HTML.
- Inline styles and tables only: mail apps (Gmail, Outlook) ignore style sheets and most
  modern CSS. No images, so nothing is blocked or missing.
"""

from dataclasses import dataclass
from datetime import date, datetime
from html import escape
from zoneinfo import ZoneInfo

from app.core.config import get_settings

# The admin panel's palette (admin/src/styles.css), light mode.
INK, MUTED, RULE, SAGE = "#1C2433", "#5A6377", "#E1E4EA", "#2E6A5C"
SIGN_OFF = ("Regards,", "The CareCircle team")
FONT = "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"


@dataclass(frozen=True)
class Email:
    subject: str
    text: str
    html: str


# --- small helpers ----------------------------------------------------------------------

def zone_name(tz: str) -> str:
    """"America/St_Johns" -> "St Johns time"."""
    return f"{tz.rsplit('/', 1)[-1].replace('_', ' ')} time"


def clock(moment: datetime, tz: str) -> str:
    """A time as the person reads it where the patient is: "08:00"."""
    return moment.astimezone(ZoneInfo(tz)).strftime("%H:%M")


def day_name(day: date) -> str:
    """"Sun 15 Nov"."""
    return day.strftime("%a %d %b").replace(" 0", " ")


def admin_link(path: str) -> str:
    return f"{get_settings().admin_panel_url.rstrip('/')}/#{path}"


# --- the layout ---------------------------------------------------------------------------

def render(*, subject: str, preview: str, title: str, greeting: str, paragraphs: list[str],
           facts: list[tuple[str, str]] | None = None, button: tuple[str, str] | None = None,
           show_link: bool = False, why: str, company: str | None = None) -> Email:
    """One email, in text and HTML, laid out like an ordinary letter: the CareCircle name,
    a heading, the message, the details, a button, a sign-off and a short footer.

    preview:   the grey line mail apps show after the subject in the inbox.
    facts:     short label/value pairs listed under the message ("Client", "Ana").
    button:    (label, link). show_link also prints the link under it, for links people
               may need to copy (password links).
    why:       why this person gets this email, and how to stop it, for the footer.
    """
    facts = facts or []
    sender = f"Sent by CareCircle for {company}." if company else "Sent by CareCircle."

    # Plain text: what the HTML says, in reading order.
    lines = [greeting, "", *[p for para in paragraphs for p in (para, "")]]
    if facts:
        lines += [f"{k}: {v}" for k, v in facts] + [""]
    if button:
        lines += [f"{button[0]}: {button[1]}", ""]
    lines += [SIGN_OFF[0], SIGN_OFF[1], "", "--", why, sender]
    text = "\n".join(lines).strip() + "\n"

    e = escape
    para = f'margin:0 0 16px;font-size:16px;line-height:1.6;color:{INK};'
    paras_html = "".join(f'<p style="{para}">{e(p)}</p>' for p in paragraphs)
    facts_html = ""
    if facts:
        rows = "".join(
            f'<tr><td style="padding:4px 16px 4px 0;color:{MUTED};font-size:15px;white-space:nowrap;'
            f'vertical-align:top;">{e(k)}:</td>'
            f'<td style="padding:4px 0;color:{INK};font-size:15px;font-weight:700;vertical-align:top;">{e(v)}</td></tr>'
            for k, v in facts)
        facts_html = (f'<table role="presentation" cellpadding="0" cellspacing="0" '
                      f'style="margin:0 0 20px;">{rows}</table>')
    button_html = ""
    if button:
        label_text, url = button
        button_html = (
            f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;">'
            f'<tr><td style="border-radius:6px;background:{SAGE};">'
            f'<a href="{e(url, quote=True)}" style="display:inline-block;padding:11px 20px;'
            f'font-family:{FONT};font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none;'
            f'border-radius:6px;">{e(label_text)}</a></td></tr></table>')
        if show_link:
            button_html += (f'<p style="margin:0 0 20px;font-size:13px;line-height:1.5;color:{MUTED};">'
                            f'If the button does not work, copy this link into your browser:<br>'
                            f'<span style="color:{INK};word-break:break-all;">{e(url)}</span></p>')

    html = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>{e(subject)}</title></head>
<body style="margin:0;padding:0;background:#FFFFFF;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">{e(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;">
<tr><td style="padding:24px 20px;font-family:{FONT};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
<tr><td style="padding:0 0 14px;border-bottom:1px solid {RULE};font-size:18px;font-weight:800;color:{SAGE};">CareCircle</td></tr>
<tr><td style="padding:24px 0 8px;">
<h1 style="margin:0 0 20px;font-size:20px;line-height:1.35;color:{INK};">{e(title)}</h1>
<p style="{para}">{e(greeting)}</p>
{paras_html}{facts_html}{button_html}
<p style="margin:8px 0 0;font-size:16px;line-height:1.6;color:{INK};">{e(SIGN_OFF[0])}<br>{e(SIGN_OFF[1])}</p>
</td></tr>
<tr><td style="padding:16px 0 0;border-top:1px solid {RULE};font-size:12px;line-height:1.5;color:{MUTED};">
{e(why)}<br>{e(sender)}
</td></tr>
</table></td></tr></table>
</body></html>
"""
    return Email(subject, text, html)


# --- the emails -----------------------------------------------------------------------------

def missed_dose_for_caregiver(name: str, patient: str, scheduled_at: datetime, tz: str) -> Email:
    when = clock(scheduled_at, tz)
    return render(
        subject=f"CareCircle: {patient} missed a dose",
        preview=f"The dose at {when} is not confirmed yet.",
        title=f"{patient} has not confirmed a dose",
        greeting=f"Hello {name},",
        paragraphs=[f"{patient} has not confirmed the dose scheduled for {when} "
                    f"({zone_name(tz)}). You may want to check in with them."],
        facts=[("Client", patient), ("Dose time", f"{when}, {zone_name(tz)}")],
        why="You get this because you look after this client in CareCircle. "
            "You can change these alerts in the CareCircle app settings.")


def missed_dose_for_supervisor(name: str, patient: str, patient_id, scheduled_at: datetime, tz: str,
                               why_you: str, company: str | None) -> Email:
    when = clock(scheduled_at, tz)
    return render(
        subject=f"CareCircle: {patient} missed a dose (supervisor alert)",
        preview=f"Dose at {when}, {zone_name(tz)}. {why_you}",
        title=f"{patient} has still not confirmed a dose",
        greeting=f"Hello {name},",
        paragraphs=[f"{patient} has not confirmed the dose scheduled for {when} ({zone_name(tz)}). "
                    f"{why_you} Please make sure someone checks on them."],
        facts=[("Client", patient), ("Dose time", f"{when}, {zone_name(tz)}")],
        button=("Open their reminders", admin_link(f"/patients/{patient_id}/reminders")),
        why="You get this as a supervisor of this client's company. "
            "You can change these alerts in your CareCircle settings.",
        company=company)


def task_not_done(name: str, patient: str, patient_id, due_at: datetime, day: date, tz: str,
                  for_supervisor: bool, company: str | None) -> Email:
    when = clock(due_at, tz)
    return render(
        subject=f"CareCircle: a task for {patient} is not done",
        preview=f"The care task planned for {when} is not marked as done.",
        title=f"A care task for {patient} is not done yet",
        greeting=f"Hello {name},",
        paragraphs=[f"A care task for {patient} planned for {when} ({zone_name(tz)}) on {day_name(day)} "
                    "is not marked as done yet."],
        facts=[("Client", patient), ("Planned for", f"{day_name(day)}, {when}, {zone_name(tz)}")],
        button=("Open the care plan", admin_link(f"/patients/{patient_id}/plan")) if for_supervisor else None,
        why=("You get this as a supervisor of this client's company." if for_supervisor else
             "You get this because you look after this client. Open the CareCircle app to see the day."),
        company=company)


def password_reset(name: str, link: str, minutes: int) -> Email:
    return render(
        subject="Reset your CareCircle password",
        preview=f"Choose a new password within {minutes} minutes.",
        title="Choose a new password",
        greeting=f"Hello {name},",
        paragraphs=[f"To choose a new password, open this link within {minutes} minutes."],
        button=("Choose a new password", link), show_link=True,
        why="You get this because someone asked to reset the password of this account. "
            "If it was not you, ignore this email: your password stays the same.")


def account_created(name: str, by: str, link: str, hours: int, company: str | None) -> Email:
    return render(
        subject="Your CareCircle account",
        preview=f"{by} created an account for you. Choose your password within {hours} hours.",
        title="Welcome to CareCircle",
        greeting=f"Hello {name},",
        paragraphs=[f"{by} has created a CareCircle account for you.",
                    f"Choose your password within {hours} hours with this link."],
        button=("Choose your password", link), show_link=True,
        why="You get this because an account was made for this email address. "
            "If you did not expect it, ignore this email.",
        company=company)


def care_invitation(patient: str) -> Email:
    return render(
        subject="You have been invited to CareCircle",
        preview=f"{patient} would like you to help look after them.",
        title=f"{patient} invited you to CareCircle",
        greeting="Hello,",
        paragraphs=[f"{patient} has invited you to help look after them on CareCircle.",
                    "Sign in (or sign up as a caregiver) with this email address to accept."],
        why="You get this because someone entered this email address in CareCircle. "
            "If you do not know them, ignore this email.")


def notification(name: str, title: str, body: str, staff: bool, company: str | None) -> Email:
    """A bell notification (permission changes, caregiver assignments), by email too.
    Staff get a button to the admin panel; patients and caregivers are pointed to the app."""
    return render(
        subject=f"CareCircle: {title}",
        preview=body,
        title=title,
        greeting=f"Hello {name},",
        paragraphs=[body] if staff else [body, "Open the CareCircle app to see what changed."],
        button=("Open your notifications", admin_link("/notifications")) if staff else None,
        why="You get this because something changed in CareCircle that concerns you or your team.",
        company=company)


def family_created(name: str, family: str) -> Email:
    """After a family sign-up: where to run the family group."""
    return render(
        subject=f"Your CareCircle family group, {family}, is ready",
        preview="Sign in to the CareCircle admin page to add the person you care for.",
        title=f"{family} is ready",
        greeting=f"Hello {name},",
        paragraphs=[f"You created the family group {family} on CareCircle, and you are its manager.",
                    "Sign in to the CareCircle admin page with this email and your password. There you "
                    "add the person you care for, give them their medicines and care plan, and choose "
                    "who looks after them. They and their caregivers then use the CareCircle app."],
        button=("Open the admin page", admin_link("/overview")),
        why="You get this because a family group was created with this email address. "
            "If it was not you, ignore this email.",
        company=family)


def email_changed(name: str, new_email: str, by: str, to_old: bool) -> Email:
    """A person's sign-in email was changed (sent to the old and the new address)."""
    if to_old:
        paragraphs = [f"{by} changed the email of your CareCircle account to {new_email}. "
                      "From now on you sign in with that address, and CareCircle emails go there.",
                      "If this is wrong, contact your care team's supervisor or manager."]
    else:
        paragraphs = [f"{by} made this the email of your CareCircle account. "
                      "From now on you sign in with this address. Your password is the same."]
    return render(
        subject="Your CareCircle email was changed",
        preview=f"You now sign in with {new_email}.",
        title="Your email was changed",
        greeting=f"Hello {name},",
        paragraphs=paragraphs,
        why="You get this because the email of a CareCircle account was changed to or from this address.")


def test_email(name: str) -> Email:
    """From the admin panel's Email page."""
    return render(
        subject="CareCircle test email",
        preview="Email from CareCircle works.",
        title="Email from CareCircle works",
        greeting=f"Hello {name},",
        paragraphs=["This is a test from the Email page of the CareCircle admin panel. "
                    "Missed-dose alerts, password links and notifications will arrive like this one."],
        why="You get this because you asked for a test email.")
