"""Exports for supervisors: a client's medicines, care tasks and shift notes for a month or a
year, as a PDF to print or a CSV for Excel.

- Medicines, month: the medication administration record (MAR). One row per medicine and
  time, one column per day; each square holds the initials of who gave the dose, or a code.
  Page 2 lists everyone whose initials appear, A to Z.
- Medicines, year: doses and adherence by month and by medicine.
- Care tasks: done on time, late, not done, by task and by caregiver, and the late or missed ones.
- Shift notes: one row per shift: date and shift, what the caregiver wrote, their signature.
  Shifts with no note are shown, and so are supervisors' corrections.
"""

import csv
import io
import uuid
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from xml.sax.saxutils import escape
from zoneinfo import ZoneInfo

from reportlab.graphics.shapes import Drawing, Line, Rect, String
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import landscape, letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.core.security import utcnow
from app.db.models import CareTask, Medicine, Organization, Reminder, User
from app.services import care_tasks as ct
from app.services import shift_notes as sn
from app.services import signatures
from app.services.reminders import local_day_bounds
from app.services.stats import missed_after_for, reminder_status

REPORTS = ("medication", "tasks", "shift-notes")

INK = colors.HexColor("#1C2433")
MUTED = colors.HexColor("#5A6377")
RULE = colors.HexColor("#C9CED6")
SAGE = colors.HexColor("#2E6A5C")
SOFT = colors.HexColor("#E6F0ED")
PAPER = colors.HexColor("#F3F4F6")
MISS = colors.HexColor("#B0242D")
MISS_BG = colors.HexColor("#FBEAEB")
DUE = colors.HexColor("#9A5A00")
DUE_BG = colors.HexColor("#FBF1E3")

_BASE = ParagraphStyle("base", fontName="Helvetica", fontSize=9, leading=12, textColor=INK)
S = {
    "body": _BASE,
    "small": ParagraphStyle("small", parent=_BASE, fontSize=8, leading=10, textColor=MUTED),
    "bold": ParagraphStyle("bold", parent=_BASE, fontName="Helvetica-Bold"),
    "h1": ParagraphStyle("h1", parent=_BASE, fontName="Helvetica-Bold", fontSize=17, leading=21),
    "h2": ParagraphStyle("h2", parent=_BASE, fontName="Helvetica-Bold", fontSize=11, leading=14, spaceBefore=8,
                         spaceAfter=4),
    "company": ParagraphStyle("company", parent=_BASE, fontName="Helvetica-Bold", fontSize=10, textColor=SAGE),
    "sign": ParagraphStyle("sign", parent=_BASE, fontName="Helvetica-Oblique", fontSize=11, leading=13,
                           textColor=SAGE),
    "right": ParagraphStyle("right", parent=_BASE, alignment=TA_RIGHT),
    "missing": ParagraphStyle("missing", parent=_BASE, fontName="Helvetica-Bold", textColor=MISS),
    "fix": ParagraphStyle("fix", parent=_BASE, fontSize=8, leading=10, textColor=DUE),
}


def p(text, style="body") -> Paragraph:
    return Paragraph(escape(str(text)).replace("\n", "<br/>"), S[style])


# --- the period -------------------------------------------------------------------------

@dataclass
class Period:
    first: date
    last: date
    is_month: bool
    label: str  # "October 2026" or "2026"
    slug: str  # "2026-10" or "2026"


def parse_period(value: str) -> Period:
    try:
        if len(value) == 7:
            first = date.fromisoformat(value + "-01")
            nxt = date(first.year + (first.month == 12), first.month % 12 + 1, 1)
            return Period(first, nxt - timedelta(days=1), True, first.strftime("%B %Y"), value)
        if len(value) == 4:
            year = int(value)
            return Period(date(year, 1, 1), date(year, 12, 31), False, value, value)
    except ValueError:
        pass
    raise ApiError(422, fields={"period": "Use YYYY-MM for a month or YYYY for a year."})


def _days(first: date, last: date):
    day = first
    while day <= last:
        yield day
        day += timedelta(days=1)


# --- shared: who signed ---------------------------------------------------------------

@dataclass
class Context:
    patient: User
    company: Organization | None
    tz: ZoneInfo
    period: Period
    exported_by: User
    now: datetime
    people: dict[uuid.UUID, User] = field(default_factory=dict)
    initials: dict[uuid.UUID, str] = field(default_factory=dict)

    def load_people(self, db: Session, ids) -> None:
        ids = {i for i in ids if i and i not in self.people}
        if ids:
            for person in db.scalars(select(User).where(User.id.in_(ids))):
                self.people[person.id] = person
            self.initials.update(signatures.initials_of(db, list(self.people.values())))


def context(db: Session, patient: User, period: Period, exported_by: User) -> Context:
    company = db.get(Organization, patient.organization_id) if patient.organization_id else None
    return Context(patient, company, ZoneInfo(patient.timezone), period, exported_by, utcnow())


def _local(ctx: Context, moment: datetime | None) -> str:
    return moment.astimezone(ctx.tz).strftime("%Y-%m-%d %H:%M") if moment else ""


# --- medicines ----------------------------------------------------------------------------

@dataclass
class Dose:
    medicine: str
    dosage: str
    day: date
    time: str  # local "HH:MM"
    status: str  # taken, missed, skipped, due, upcoming
    code: str  # initials, P, M, R, S, or "" (not due yet)
    by: uuid.UUID | None
    confirmed_at: datetime | None
    reason: str | None


def doses(db: Session, ctx: Context) -> list[Dose]:
    start = local_day_bounds(ctx.period.first, ctx.tz)[0]
    end = local_day_bounds(ctx.period.last, ctx.tz)[1]
    rows = db.execute(select(Reminder, Medicine.name, Medicine.dosage).join(Medicine)
                      .where(Reminder.patient_id == ctx.patient.id, Reminder.scheduled_at >= start,
                             Reminder.scheduled_at < end)
                      .order_by(Reminder.scheduled_at)).all()
    window = missed_after_for(db, [ctx.patient.id]).get(ctx.patient.id)
    ctx.load_people(db, [r.given_by for r, _, _ in rows] + [r.skipped_by for r, _, _ in rows])
    out = []
    for r, name, dosage in rows:
        status = reminder_status(r.scheduled_at, r.acknowledged_at, ctx.now, r.skipped_at, window)
        by = r.given_by if status == "taken" else r.skipped_by if status == "skipped" else None
        if status == "taken":
            code = ctx.initials[r.given_by] if r.given_by else "P"
        elif status == "skipped":
            code = "R" if r.skipped_by else "S"
        elif status == "missed":
            code = "M"
        else:
            code = ""
        local = r.scheduled_at.astimezone(ctx.tz)
        out.append(Dose(name, dosage or "", local.date(), local.strftime("%H:%M"), status, code, by,
                        r.acknowledged_at or r.skipped_at, r.skip_reason))
    return out


def medication_csv(db: Session, ctx: Context) -> str:
    rows = [["date", "time", "medicine", "dosage", "status", "code", "byInitials", "byName", "recordedAt", "reason"]]
    for d in doses(db, ctx):
        who = ctx.people.get(d.by)
        rows.append([d.day.isoformat(), d.time, d.medicine, d.dosage,
                     {"skipped": "refused" if d.code == "R" else "skipped"}.get(d.status, d.status),
                     d.code, ctx.initials.get(d.by, "P" if d.code == "P" else ""), who.name if who else "",
                     _local(ctx, d.confirmed_at), d.reason or ""])
    return _csv(rows)


# --- tasks --------------------------------------------------------------------------------

@dataclass
class TaskDay:
    day: date
    title: str
    due: str  # "09:30" or "Any time"
    status: str  # done, late, skipped, missed (only past ones)
    by: uuid.UUID | None
    done_at: datetime | None
    note: str


def task_days(db: Session, ctx: Context) -> list[TaskDay]:
    out = []
    today = ctx.now.astimezone(ctx.tz).date()
    has_tasks = db.scalar(select(CareTask.id).where(CareTask.patient_id == ctx.patient.id).limit(1))
    if not has_tasks:
        return out
    for day in _days(ctx.period.first, min(ctx.period.last, today)):
        for o in ct.day_for(db, [ctx.patient], day, ctx.now)[0].occurrences:
            if o.status in ("due", "upcoming"):
                continue
            c = o.completion
            out.append(TaskDay(day, o.task.title, o.task.time_of_day.strftime("%H:%M") if o.task.time_of_day
                               else "Any time", o.status, c.done_by if c else None, c.done_at if c else None,
                               (c.reason or c.note or "") if c else ""))
    ctx.load_people(db, [t.by for t in out])
    return out


def tasks_csv(db: Session, ctx: Context) -> str:
    rows = [["date", "task", "due", "status", "byInitials", "byName", "doneAt", "note"]]
    for t in task_days(db, ctx):
        who = ctx.people.get(t.by)
        status = {"missed": "not done (no one marked it)", "skipped": "not done"}.get(t.status, t.status)
        rows.append([t.day.isoformat(), t.title, t.due, status, ctx.initials.get(t.by, ""), who.name if who else "",
                     _local(ctx, t.done_at), t.note])
    return _csv(rows)


# --- shift notes ------------------------------------------------------------------------

def shift_rows(db: Session, ctx: Context):
    """(day, shift, note or None) in order; None = no note was written."""
    notes = sn.notes_between(db, ctx.patient.id, ctx.period.first, ctx.period.last)
    missing = sn.missing_shifts(db, ctx.patient, ctx.period.first, ctx.period.last, notes, ctx.now)
    ctx.load_people(db, [n.written_by for n in notes] + [n.corrected_by for n in notes])
    rows = [(n.day, sn.Shift(n.shift_start, n.shift_end), n) for n in notes]
    rows += [(d, s, None) for d, s in missing]
    rows.sort(key=lambda r: (r[0], r[1].start, r[2].written_at if r[2] else ctx.now))
    return rows


def shift_notes_csv(db: Session, ctx: Context) -> str:
    rows = [["date", "shift", "mood", "note", "initials", "signature", "name", "writtenAt", "late",
             "correctedBy", "correctedAt", "correctionReason", "originalText"]]
    for day, shift, n in shift_rows(db, ctx):
        if n is None:
            rows.append([day.isoformat(), shift.label, "", "NO NOTE WRITTEN", "", "", "", "", "", "", "", "", ""])
            continue
        fixer = ctx.people.get(n.corrected_by)
        rows.append([day.isoformat(), shift.label, n.mood or "", n.text, n.signed_initials, n.signed_signature,
                     ctx.people[n.written_by].name, _local(ctx, n.written_at), "yes" if sn.is_late(n, ctx.tz) else "",
                     fixer.name if fixer else "", _local(ctx, n.corrected_at), n.correction_reason or "",
                     n.original_text or ""])
    return _csv(rows)


def _csv(rows: list[list]) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    for row in rows:  # a cell starting with = + - @ would run as a formula in Excel
        writer.writerow(["'" + v if isinstance(v, str) and v[:1] in ("=", "+", "-", "@") else v for v in row])
    return "﻿" + buffer.getvalue()


# --- PDF: page furniture -------------------------------------------------------------------

def _doc(buffer, ctx: Context, title: str, wide: bool) -> SimpleDocTemplate:
    size = landscape(letter) if wide else letter
    margin = 0.5 * inch if wide else 0.7 * inch
    exported = ctx.now.astimezone(ZoneInfo(ctx.exported_by.timezone)).strftime("%d %B %Y at %H:%M")

    def furniture(canvas, doc):
        canvas.saveState()
        w, _ = size
        canvas.setStrokeColor(RULE)
        canvas.setLineWidth(0.75)
        canvas.line(margin, 0.55 * inch, w - margin, 0.55 * inch)
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(MUTED)
        canvas.drawString(margin, 0.4 * inch, f"{title}, {ctx.patient.name}, {ctx.period.label}")
        canvas.drawString(margin, 0.27 * inch, f"Exported by {ctx.exported_by.name} on {exported}. "
                          "This export is recorded in the access log.")
        canvas.drawRightString(w - margin, 0.4 * inch, f"Page {doc.page}")
        canvas.restoreState()

    doc = SimpleDocTemplate(buffer, pagesize=size, leftMargin=margin, rightMargin=margin, topMargin=margin,
                            bottomMargin=0.8 * inch, title=f"{title}, {ctx.patient.name}, {ctx.period.label}",
                            author=ctx.company.name if ctx.company else "CareCircle")
    doc.furniture = furniture
    return doc


def _build(doc: SimpleDocTemplate, story: list) -> None:
    doc.build(story, onFirstPage=doc.furniture, onLaterPages=doc.furniture)


def _letterhead(ctx: Context, title: str, width: float, stats: list[tuple[str, str, colors.Color]],
                details: list[tuple[str, str]]) -> list:
    left = [p(ctx.company.name if ctx.company else "CareCircle", "company"), Spacer(1, 3), p(title, "h1"),
            p(ctx.period.label, "small")]
    cells = [[Paragraph(f'<font size="14"><b>{escape(v)}</b></font>', ParagraphStyle(
        "st", parent=_BASE, textColor=c, alignment=TA_RIGHT)) for _, v, c in stats],
        [Paragraph(escape(k), ParagraphStyle("sl", parent=S["small"], alignment=TA_RIGHT)) for k, _, _ in stats]]
    stat_w = 62
    stat_table = Table(cells, colWidths=[stat_w] * len(stats)) if stats else Spacer(1, 1)
    head = Table([[left, stat_table]], colWidths=[width - stat_w * len(stats), stat_w * len(stats)])
    head.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "BOTTOM"), ("LINEBELOW", (0, 0), (-1, 0), 1.5, SAGE),
                              ("BOTTOMPADDING", (0, 0), (-1, -1), 8), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                              ("RIGHTPADDING", (0, 0), (-1, -1), 0)]))
    strip = Table([[[p(k, "small"), p(v, "bold")] for k, v in details]],
                  colWidths=[width / len(details)] * len(details))
    strip.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, 0), 0.75, RULE), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                               ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 8)]))
    return [head, strip, Spacer(1, 10)]


def _patient_details(ctx: Context, *extra: tuple[str, str]) -> list[tuple[str, str]]:
    return [("Client", ctx.patient.name), *extra, ("Period", _range(ctx.period))]


def _range(period: Period) -> str:
    return f"{period.first:%d %b %Y} to {period.last:%d %b %Y}"


def _grid(data, widths, header_rows=1, extra=()):
    table = Table(data, colWidths=widths, repeatRows=header_rows)
    table.setStyle(TableStyle([
        ("FONT", (0, 0), (-1, header_rows - 1), "Helvetica-Bold", 8),
        ("TEXTCOLOR", (0, 0), (-1, header_rows - 1), MUTED),
        ("LINEBELOW", (0, header_rows - 1), (-1, header_rows - 1), 1, INK),
        ("LINEBELOW", (0, header_rows), (-1, -1), 0.5, RULE),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 4), ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        *extra]))
    return table


def _pct(part: int, whole: int) -> str:
    return f"{round(100 * part / whole)}%" if whole else "-"


# --- PDF: medication record (month) -------------------------------------------------------

def mar_pdf(db: Session, ctx: Context) -> bytes:
    buffer = io.BytesIO()
    title = "Medication administration record"
    doc = _doc(buffer, ctx, title, wide=True)
    width = doc.width
    all_doses = doses(db, ctx)
    past = [d for d in all_doses if d.status in ("taken", "missed", "skipped")]
    counts = Counter(d.code if d.code in ("M", "R", "S") else "given" for d in past)
    meds = sorted({(d.medicine, d.dosage, d.time) for d in all_doses}, key=lambda m: (m[0].lower(), m[2]))
    days = list(_days(ctx.period.first, ctx.period.last))
    by_cell = {(d.medicine, d.dosage, d.time, d.day): d for d in all_doses}
    story = _letterhead(ctx, title, width,
                        [("Doses due", str(len(past)), INK), ("Given", str(counts["given"]), SAGE),
                         ("Missed", str(counts["M"]), MISS), ("Refused", str(counts["R"]), DUE),
                         ("Adherence", _pct(counts["given"], len(past) - counts["S"]), SAGE)],
                        _patient_details(ctx, ("Medicines", str(len({m[0] for m in meds})))))
    if not meds:
        story.append(p("No medicine doses were planned in this period."))
    else:
        name_w, time_w = 1.5 * inch, 0.5 * inch
        day_w = (width - name_w - time_w) / len(days)
        header = [p("Medicine", "small"), p("Time", "small")] + [
            Paragraph(f'<font size="6.5" color="{"#2E6A5C" if d.weekday() >= 5 else "#5A6377"}"><b>{d.day}</b></font>',
                      ParagraphStyle("d", parent=_BASE, alignment=1)) for d in days]
        data, styles = [header], []
        for row, (name, dosage, at) in enumerate(meds, start=1):
            line = [[p(name, "bold"), p(dosage, "small")] if dosage else p(name, "bold"), p(at, "bold")]
            for col, day in enumerate(days, start=2):
                dose = by_cell.get((name, dosage, at, day))
                code = dose.code if dose else ""
                line.append(code)
                if code == "M":
                    styles += [("BACKGROUND", (col, row), (col, row), MISS_BG), ("TEXTCOLOR", (col, row), (col, row), MISS)]
                elif code == "R":
                    styles += [("BACKGROUND", (col, row), (col, row), DUE_BG), ("TEXTCOLOR", (col, row), (col, row), DUE)]
                elif code in ("S",) or dose is None:
                    styles += [("BACKGROUND", (col, row), (col, row), PAPER)]
            data.append(line)
        grid = Table(data, colWidths=[name_w, time_w] + [day_w] * len(days), repeatRows=1)
        grid.setStyle(TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.5, RULE), ("BACKGROUND", (0, 0), (-1, 0), PAPER),
            ("FONT", (2, 1), (-1, -1), "Helvetica", 6.5), ("ALIGN", (1, 0), (-1, -1), "CENTER"),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("LEFTPADDING", (2, 0), (-1, -1), 0),
            ("RIGHTPADDING", (2, 0), (-1, -1), 0), ("TOPPADDING", (0, 1), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 1), (-1, -1), 5), *styles]))
        story.append(grid)
    key = [("Initials", "Given by that person (see the signature list)"), ("P", "Taken: the client confirmed it in the app"),
           ("M", "Missed: no one confirmed it"), ("R", "Refused by the client (recorded by a caregiver)"),
           ("S", "Skipped by the client in the app"), ("Grey", "No dose planned that day")]
    key_table = Table([[p(k, "bold"), p(v, "small")] for k, v in key], colWidths=[0.7 * inch, 3.6 * inch])
    key_table.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 1),
                                   ("BOTTOMPADDING", (0, 0), (-1, -1), 1)]))
    note = p("Each set of initials belongs to one person in the company: when two names match, the second "
             "person gets an extra letter. The signature list on the last page shows everyone whose initials "
             "appear on it, numbered, A to Z.", "small")
    story += [Spacer(1, 10), Table([[[p("Key", "h2"), key_table], [p("Whose initials are these?", "h2"), note]]],
                                   colWidths=[width / 2, width / 2], style=[("VALIGN", (0, 0), (-1, -1), "TOP"),
                                                                            ("LEFTPADDING", (0, 0), (-1, -1), 0)])]
    # The signature list, on its own page: one row per person whose initials appear, A to Z.
    given = Counter(d.by for d in past if d.by)
    signers = sorted((ctx.people[i] for i in given), key=lambda u: ctx.initials[u.id])
    if signers:
        rows = [["No.", "Initials", "Name", "Role", "Doses given", "Signature"]]
        rows += [[str(n), p(ctx.initials[u.id], "bold"), p(u.name, "bold"), u.role.title(), str(given[u.id]),
                  p(signatures.signature_of(u), "sign")] for n, u in enumerate(signers, start=1)]
        story += [PageBreak(), p("Signature list", "h1"),
                  p(f"{ctx.patient.name}, {ctx.period.label}: the {len(signers)} "
                    f"{'person' if len(signers) == 1 else 'people'} who gave or recorded doses, A to Z by initials. "
                    "Initials are unique in the company and cannot be changed by the caregiver.", "small"),
                  Spacer(1, 10),
                  _grid(rows, [0.5 * inch, 0.8 * inch, 2.6 * inch, 1.3 * inch, 1.1 * inch, width - 6.3 * inch], extra=[
                      ("ALIGN", (0, 0), (0, -1), "RIGHT"), ("ALIGN", (4, 0), (4, -1), "RIGHT"),
                      ("LEFTPADDING", (5, 0), (5, -1), 24),
                      ("VALIGN", (0, 1), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 1), (-1, -1), 7),
                      ("BOTTOMPADDING", (0, 1), (-1, -1), 7)])]
    _build(doc, story)
    return buffer.getvalue()


# --- PDF: medication summary (year) --------------------------------------------------------

def medication_year_pdf(db: Session, ctx: Context) -> bytes:
    buffer = io.BytesIO()
    title = "Medication summary"
    doc = _doc(buffer, ctx, title, wide=False)
    width = doc.width
    past = [d for d in doses(db, ctx) if d.status in ("taken", "missed", "skipped")]
    by_month: dict[int, Counter] = defaultdict(Counter)
    by_med: dict[str, Counter] = defaultdict(Counter)
    missed_at: dict[str, Counter] = defaultdict(Counter)
    for d in past:
        kind = "given" if d.status == "taken" else "M" if d.code == "M" else d.code
        by_month[d.day.month][kind] += 1
        by_med[d.medicine][kind] += 1
        if kind == "M":
            missed_at[d.medicine][d.time] += 1
    total = Counter()
    for c in by_month.values():
        total.update(c)
    due_total = sum(total.values()) - total["S"]
    story = _letterhead(ctx, title, width, [("Doses due", str(sum(total.values())), INK),
                                            ("Given", str(total["given"]), SAGE), ("Missed", str(total["M"]), MISS),
                                            ("Adherence", _pct(total["given"], due_total), SAGE)],
                        _patient_details(ctx, ("Medicines", str(len(by_med)))))
    months = sorted(by_month)
    if months:
        chart = Drawing(width, 150)
        chart.add(Line(24, 20, width, 20, strokeColor=RULE))
        chart.add(String(0, 17, "0%", fontSize=7, fillColor=MUTED))
        chart.add(String(0, 137, "100%", fontSize=7, fillColor=MUTED))
        slot = (width - 30) / 12
        for m in range(1, 13):
            c = by_month.get(m)
            x = 30 + (m - 1) * slot
            chart.add(String(x + slot * 0.3, 6, date(2000, m, 1).strftime("%b"), fontSize=7, fillColor=MUTED))
            if not c:
                continue
            share = c["given"] / max(1, sum(c.values()) - c["S"])
            height = 115 * share
            chart.add(Rect(x + slot * 0.2, 20, slot * 0.6, height, fillColor=SAGE, strokeColor=None))
            chart.add(String(x + slot * 0.25, 24 + height, f"{round(share * 100)}%", fontSize=7, fillColor=INK))
        story += [p("Doses given, by month", "h2"), chart]
    rows = [["Month", "Doses due", "Given", "Missed", "Refused", "Skipped", "Adherence"]]
    for m in months:
        c = by_month[m]
        rows.append([date(2000, m, 1).strftime("%B"), sum(c.values()), c["given"], c["M"], c["R"], c["S"],
                     _pct(c["given"], sum(c.values()) - c["S"])])
    rows.append(["Year", sum(total.values()), total["given"], total["M"], total["R"], total["S"],
                 _pct(total["given"], due_total)])
    story += [p("By month", "h2"), _grid(rows, [1.6 * inch] + [(width - 1.6 * inch) / 6] * 6, extra=[
        ("ALIGN", (1, 0), (-1, -1), "RIGHT"), ("FONT", (0, -1), (-1, -1), "Helvetica-Bold", 9),
        ("LINEABOVE", (0, -1), (-1, -1), 1, INK)])]
    med_rows = [["Medicine", "Due", "Given", "Adherence", "Most often missed at"]]
    for name in sorted(by_med, key=str.lower):
        c = by_med[name]
        often = ", ".join(t for t, _ in missed_at[name].most_common(2)) or "Never missed"
        med_rows.append([p(name), sum(c.values()), c["given"], _pct(c["given"], sum(c.values()) - c["S"]), often])
    story += [p("By medicine", "h2"), _grid(med_rows, [2.4 * inch, 0.7 * inch, 0.7 * inch, 0.9 * inch,
                                                       width - 4.7 * inch],
                                            extra=[("ALIGN", (1, 0), (3, -1), "RIGHT")])]
    if not past:
        story.append(p("No doses were due in this period."))
    _build(doc, story)
    return buffer.getvalue()


# --- PDF: care tasks ------------------------------------------------------------------------

def tasks_pdf(db: Session, ctx: Context) -> bytes:
    buffer = io.BytesIO()
    title = "Care task analysis"
    doc = _doc(buffer, ctx, title, wide=False)
    width = doc.width
    rows = task_days(db, ctx)
    c = Counter(t.status for t in rows)
    not_done = c["missed"] + c["skipped"]
    story = _letterhead(ctx, title, width, [("Tasks due", str(len(rows)), INK), ("On time", str(c["done"]), SAGE),
                                            ("Late", str(c["late"]), DUE), ("Not done", str(not_done), MISS),
                                            ("Done", _pct(c["done"] + c["late"], len(rows)), SAGE)],
                        _patient_details(ctx, ("Planned tasks", str(len({t.title for t in rows})))))
    by_task: dict[tuple[str, str], Counter] = defaultdict(Counter)
    delays: dict[tuple[str, str], list[float]] = defaultdict(list)
    for t in rows:
        by_task[(t.title, t.due)][t.status] += 1
        if t.status == "late" and t.done_at and t.due != "Any time":
            due_at = datetime.combine(t.day, datetime.strptime(t.due, "%H:%M").time(), tzinfo=ctx.tz)
            delays[(t.title, t.due)].append((t.done_at - due_at).total_seconds() / 60)
    task_rows = [["Task", "Time", "Due", "On time", "Late", "Not done", "Avg delay", "Done"]]
    for (title_, due), k in sorted(by_task.items(), key=lambda x: (x[0][1], x[0][0])):
        n = sum(k.values())
        late = delays[(title_, due)]
        task_rows.append([p(title_), due, n, k["done"], k["late"], k["missed"] + k["skipped"],
                          f"{round(sum(late) / len(late))} min" if late else "-", _pct(k["done"] + k["late"], n)])
    story += [p("By task", "h2"), _grid(task_rows, [2.0 * inch, 0.55 * inch, 0.55 * inch, 0.7 * inch, 0.55 * inch,
                                                    0.8 * inch, 0.85 * inch, width - 6.0 * inch],
                                        extra=[("ALIGN", (2, 0), (-1, -1), "RIGHT")])]
    # By caregiver: everyone who marked tasks, most not-done first (on big teams this is
    # the useful order), then A to Z.
    per: dict[uuid.UUID, Counter] = defaultdict(Counter)
    for t in rows:
        if t.by:
            per[t.by][t.status] += 1
    if per:
        people_rows = [["Initials", "Caregiver", "Tasks marked", "On time", "Late", "Not done"]]
        for uid in sorted(per, key=lambda u: (-(per[u]["skipped"] + per[u]["late"]), ctx.initials[u])):
            k = per[uid]
            people_rows.append([ctx.initials[uid], p(ctx.people[uid].name), sum(k.values()),
                                _pct(k["done"], sum(k.values())), k["late"], k["skipped"]])
        story += [p("By caregiver", "h2"), _grid(people_rows, [0.7 * inch, 2.2 * inch] + [(width - 2.9 * inch) / 4] * 4,
                                                 extra=[("ALIGN", (2, 0), (-1, -1), "RIGHT")])]
    problems = [t for t in rows if t.status in ("late", "missed", "skipped")]
    if problems:
        prob_rows = [["Date", "Task", "Due", "Done at", "By", "Note or reason"]]
        for t in problems:
            done = t.done_at.astimezone(ctx.tz).strftime("%H:%M") if t.status == "late" and t.done_at else "Not done"
            prob_rows.append([f"{t.day:%d %b}", p(t.title), t.due, done, ctx.initials.get(t.by, ""),
                              p(t.note or ("No one marked it" if t.status == "missed" else ""))])
        styles = [("TEXTCOLOR", (3, i), (3, i), MISS) for i, r in enumerate(prob_rows) if r[3] == "Not done"]
        story += [p("Late and not done", "h2"), _grid(prob_rows, [0.6 * inch, 1.7 * inch, 0.6 * inch, 0.7 * inch,
                                                                  0.45 * inch, width - 4.05 * inch], extra=styles)]
    if not rows:
        story.append(p("No care tasks were due in this period."))
    _build(doc, story)
    return buffer.getvalue()


# --- PDF: shift notes ---------------------------------------------------------------------

def shift_notes_pdf(db: Session, ctx: Context) -> bytes:
    buffer = io.BytesIO()
    title = "Shift notes"
    doc = _doc(buffer, ctx, title, wide=False)
    width = doc.width
    rows = shift_rows(db, ctx)
    written = [n for _, _, n in rows if n]
    story = _letterhead(ctx, title, width, [("Notes", str(len(written)), INK),
                                            ("No note", str(len(rows) - len(written)), MISS),
                                            ("Late", str(sum(sn.is_late(n, ctx.tz) for n in written)), DUE),
                                            ("Corrected", str(sum(1 for n in written if n.corrected_at)), DUE)],
                        _patient_details(ctx))
    data = [["Date and shift", "How the client was during the shift", "Signature"]]
    styles = [("BACKGROUND", (0, 0), (-1, 0), SOFT), ("GRID", (0, 0), (-1, -1), 0.75, INK),
              ("VALIGN", (0, 0), (-1, -1), "TOP"), ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8),
              ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]
    for i, (day, shift, n) in enumerate(rows, start=1):
        left = [p(f"{day:%d %b %Y}", "bold"), p(shift.label, "small")]
        if n is None:
            data.append([left, p("No note written for this shift.", "missing"), ""])
            styles += [("BACKGROUND", (1, i), (2, i), MISS_BG), ("SPAN", (1, i), (2, i))]
            continue
        middle = []
        if n.mood:
            middle.append(p(n.mood.title(), "small"))
        middle.append(p(n.text))
        if n.corrected_at:
            fixer = ctx.people.get(n.corrected_by)
            middle.append(p(f"Corrected by {fixer.name if fixer else 'a supervisor'} on "
                            f"{n.corrected_at.astimezone(ctx.tz):%d %b %Y at %H:%M}. Reason: {n.correction_reason.rstrip('.!?')}. "
                            f"The caregiver wrote: “{n.original_text}”", "fix"))
        late = sn.is_late(n, ctx.tz)
        middle.append(p(f"Written at {n.written_at.astimezone(ctx.tz):%d %b, %H:%M}"
                        + (" (written late)" if late else ""), "small"))
        data.append([left, middle, [p(n.signed_signature, "sign"),
                                    p(f"{n.signed_initials}, {ctx.people[n.written_by].name}", "small")]])
    if len(data) == 1:
        story.append(p("No shifts in this period yet."))
    else:
        table = Table(data, colWidths=[1.15 * inch, width - 2.65 * inch, 1.5 * inch], repeatRows=1)
        table.setStyle(TableStyle(styles))
        story.append(table)
    story += [Spacer(1, 6), p("One note for every shift, oldest first. “Written at” is the time the app "
                              "saved the note; more than 2 hours after the shift ended counts as late.", "small")]
    _build(doc, story)
    return buffer.getvalue()


# --- the entry point ------------------------------------------------------------------------

def export(db: Session, report: str, patient: User, period: Period, exported_by: User,
           fmt: str) -> tuple[bytes, str, str]:
    """Returns (content, media type, file name)."""
    ctx = context(db, patient, period, exported_by)
    safe_name = "".join(ch if ch.isalnum() else "-" for ch in patient.name).strip("-").lower() or "client"
    if report == "medication":
        name = "medication-record" if period.is_month else "medication-summary"
        content = (medication_csv(db, ctx).encode() if fmt == "csv"
                   else mar_pdf(db, ctx) if period.is_month else medication_year_pdf(db, ctx))
    elif report == "tasks":
        name = "care-tasks"
        content = tasks_csv(db, ctx).encode() if fmt == "csv" else tasks_pdf(db, ctx)
    else:
        name = "shift-notes"
        content = shift_notes_csv(db, ctx).encode() if fmt == "csv" else shift_notes_pdf(db, ctx)
    media = "text/csv; charset=utf-8" if fmt == "csv" else "application/pdf"
    return content, media, f"{name}-{safe_name}-{period.slug}.{fmt}"
