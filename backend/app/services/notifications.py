"""Notifications: a message for one person, kept so the admin panel and the app can show it,
pushed to their phone if they use the app, and emailed to their registered address.

Permission changes and caregiver assignments are announced to the people concerned and
to the supervisors and managers of their company (not to the person who made the change),
so a manager always knows when a supervisor changed what someone may do or who looks
after whom. Messages name permissions and people, never health information.
"""

import logging
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.permissions import PERMISSIONS
from app.db.models import Notification, Organization, PushToken, User
from app.jobs import notify
from app.services import emails, mailer

logger = logging.getLogger("carecircle.notifications")

PERMISSIONS_CHANGED = "permissions.changed"
CARE_LINKED = "care.linked"
INCIDENT = "record.incident"
CARE_UNLINKED = "care.unlinked"


def _names(codes: set[str]) -> str:
    return "; ".join(PERMISSIONS[code][1] for code in sorted(codes))


def _what_changed(given: set[str], removed: set[str]) -> str:
    parts = []
    if given:
        parts.append(f"Given: {_names(given)}.")
    if removed:
        parts.append(f"Taken away: {_names(removed)}.")
    return " ".join(parts)


def company_supervisors(db: Session, organization_id: uuid.UUID | None) -> list[User]:
    """The people who run a company: its supervisors and managers."""
    if organization_id is None:
        return []
    return list(db.scalars(select(User).where(User.organization_id == organization_id,
                                              User.role.in_(("supervisor", "manager")),
                                              User.is_active.is_(True))))


def add(db: Session, recipients: list[User], kind: str, title: str, body: str,
        actor: User | None, about: User | None) -> list[tuple[uuid.UUID, str, str]]:
    """Store one notification per recipient (each once). Returns what to push after commit."""
    pushes, seen = [], set()
    for person in recipients:
        if person.id in seen or not person.is_active:
            continue
        seen.add(person.id)
        db.add(Notification(user_id=person.id, kind=kind, title=title, body=body,
                            actor_id=actor.id if actor else None, about_user_id=about.id if about else None))
        pushes.append((person.id, title, body))
    return pushes


MISSED_DOSE = "dose.missed"


def missed_dose_for_supervisor(db: Session, supervisor_id: uuid.UUID, patient_id: uuid.UUID,
                               patient_name: str, message: str) -> None:
    """A missed-dose alert on a supervisor's bell (the jobs program; the caller commits)."""
    db.add(Notification(user_id=supervisor_id, kind=MISSED_DOSE, title=f"{patient_name} missed a dose",
                        body=message, about_user_id=patient_id))


MISSED_TASK = "task.missed"


def missed_task_for_supervisor(db: Session, supervisor_id: uuid.UUID, patient_id: uuid.UUID,
                               patient_name: str, message: str) -> None:
    """A missed-care-task alert on a supervisor's bell (the jobs program; the caller commits)."""
    db.add(Notification(user_id=supervisor_id, kind=MISSED_TASK, title=f"{patient_name}: a care task is not done",
                        body=message, about_user_id=patient_id))


def send_pushes(db: Session, pushes: list[tuple[uuid.UUID, str, str]]) -> None:
    """After the change is saved: push each notification to the person's phone and email it
    to their registered address. Best effort: a push or email that fails never undoes the
    change, and the notification stays on their bell."""
    for user_id, title, body in pushes:
        tokens = list(db.scalars(select(PushToken.token).where(PushToken.user_id == user_id)))
        if tokens:
            try:
                notify.push(tokens, title, body)
            except Exception as exc:  # noqa: BLE001 - the network may fail; the notification is stored
                logger.warning("Push failed: %s", type(exc).__name__)
        person = db.get(User, user_id)
        if person is None or not person.is_active:
            continue
        company = db.get(Organization, person.organization_id) if person.organization_id else None
        try:
            mailer.send(person.email, emails.notification(
                person.name, title, body, staff=person.role in ("supervisor", "manager", "admin"),
                company=company.name if company else None))
        except Exception as exc:  # noqa: BLE001
            logger.warning("Notification email failed: %s", type(exc).__name__)


def person_permissions_changed(db: Session, actor: User, target: User, given: set[str],
                               removed: set[str]) -> list[tuple[uuid.UUID, str, str]]:
    """One person's permissions changed: tell them and their company's supervisors."""
    if not given and not removed:
        return []
    what = _what_changed(given, removed)
    pushes = add(db, [target], PERMISSIONS_CHANGED, "Your permissions changed",
                 f"{actor.name} changed what you may do in CareCircle. {what}", actor, target)
    others = [s for s in company_supervisors(db, target.organization_id) if s.id not in (actor.id, target.id)]
    pushes += add(db, others, PERMISSIONS_CHANGED, f"{target.name}'s permissions changed",
                  f"{actor.name} changed what {target.name} may do. {what}", actor, target)
    return pushes


def role_permissions_changed(db: Session, actor: User, role_name: str,
                             changes: dict[uuid.UUID, tuple[set[str], set[str]]]
                             ) -> list[tuple[uuid.UUID, str, str]]:
    """A role's permissions changed. `changes` maps each affected person to what they gained
    and lost (people who had a permission taken away from them personally see no change).
    Each of them is told, and each company's supervisors get one summary."""
    pushes: list[tuple[uuid.UUID, str, str]] = []
    if not changes:
        return pushes
    people = {u.id: u for u in db.scalars(select(User).where(User.id.in_(changes)))}
    by_company: dict[uuid.UUID | None, list[User]] = {}
    for user_id, (given, removed) in changes.items():
        person = people[user_id]
        if person.id != actor.id:
            pushes += add(db, [person], PERMISSIONS_CHANGED, "Your permissions changed",
                          f"{actor.name} changed what the {role_name} role may do. "
                          f"{_what_changed(given, removed)}", actor, person)
        by_company.setdefault(person.organization_id, []).append(person)
    all_given = set().union(*(g for g, _ in changes.values()))
    all_removed = set().union(*(r for _, r in changes.values()))
    for company_id, members in by_company.items():
        count = len(members)
        supervisors = [s for s in company_supervisors(db, company_id)
                       if s.id != actor.id and s.id not in changes]  # those were told above
        pushes += add(db, supervisors, PERMISSIONS_CHANGED, f"The {role_name} role changed",
                      f"{actor.name} changed what the {role_name} role may do, for {count} "
                      f"{'person' if count == 1 else 'people'} in your company. "
                      f"{_what_changed(all_given, all_removed)}", actor, None)
    return pushes


def care_link_changed(db: Session, actor: User, patient: User, caregiver: User,
                      linked: bool) -> list[tuple[uuid.UUID, str, str]]:
    """A supervisor assigned a caregiver to a patient, or removed them: tell both."""
    if linked:
        pushes = add(db, [caregiver], CARE_LINKED, f"You've been assigned to {patient.name}",
                     f"{actor.name} assigned you to {patient.name}. You can see their reminders, "
                     "records and care plan in the app.", actor, patient)
        pushes += add(db, [patient], CARE_LINKED, f"{caregiver.name} has been assigned as your caregiver",
                      f"{actor.name} assigned {caregiver.name} as your caregiver.", actor, caregiver)
    else:
        pushes = add(db, [caregiver], CARE_UNLINKED, f"You're no longer assigned to {patient.name}",
                     f"{actor.name} removed you from {patient.name}'s care.", actor, patient)
        pushes += add(db, [patient], CARE_UNLINKED, f"{caregiver.name} is no longer your caregiver",
                      f"{actor.name} removed {caregiver.name} from your care.", actor, caregiver)
    # The company's other supervisors and its managers.
    others = [s for s in company_supervisors(db, patient.organization_id) if s.id != actor.id]
    if linked:
        pushes += add(db, others, CARE_LINKED, f"{caregiver.name} assigned to {patient.name}",
                      f"{actor.name} assigned {caregiver.name} as {patient.name}'s caregiver.", actor, patient)
    else:
        pushes += add(db, others, CARE_UNLINKED, f"{caregiver.name} removed from {patient.name}'s care",
                      f"{actor.name} removed {caregiver.name} from {patient.name}'s care.", actor, patient)
    return pushes


def names(people: list[str]) -> str:
    """["Ana"] -> "Ana"; ["Ana", "Bob", "Cy"] -> "Ana, Bob and Cy"."""
    return people[0] if len(people) == 1 else f"{', '.join(people[:-1])} and {people[-1]}"


def care_links_added(db: Session, actor: User, pairs: list[tuple[User, User]]) -> list[tuple[uuid.UUID, str, str]]:
    """Several assignments at once ((patient, caregiver) pairs, one company): one message per
    person, not one per pair."""
    if len(pairs) == 1:
        return care_link_changed(db, actor, pairs[0][0], pairs[0][1], linked=True)
    pushes: list[tuple[uuid.UUID, str, str]] = []
    by_caregiver: dict[uuid.UUID, tuple[User, list[User]]] = {}
    by_patient: dict[uuid.UUID, tuple[User, list[User]]] = {}
    for patient, caregiver in pairs:
        by_caregiver.setdefault(caregiver.id, (caregiver, []))[1].append(patient)
        by_patient.setdefault(patient.id, (patient, []))[1].append(caregiver)
    for caregiver, patients in by_caregiver.values():
        who = names([p.name for p in patients])
        title = (f"You've been assigned to {who}" if len(patients) <= 3
                 else f"You've been assigned to {len(patients)} patients")
        pushes += add(db, [caregiver], CARE_LINKED, title,
                      f"{actor.name} assigned you to {who}. You can see their reminders, records and "
                      "care plans in the app.", actor, patients[0] if len(patients) == 1 else None)
    for patient, caregivers in by_patient.values():
        who = names([c.name for c in caregivers])
        several = len(caregivers) > 1
        pushes += add(db, [patient], CARE_LINKED,
                      f"{who} {'have' if several else 'has'} been assigned as your caregiver{'s' if several else ''}",
                      f"{actor.name} assigned {who} as your caregiver{'s' if several else ''}.", actor,
                      caregivers[0] if not several else None)
    others = [s for s in company_supervisors(db, pairs[0][0].organization_id) if s.id != actor.id]
    lines = [f"{c.name} to {names([p.name for p in ps])}" for c, ps in by_caregiver.values()]
    pushes += add(db, others, CARE_LINKED, f"{len(pairs)} caregiver assignments",
                  f"{actor.name} assigned {'; '.join(lines)}.", actor, None)
    return pushes


def incident_recorded(db: Session, author: User, patient: User, severity: str | None,
                      occurred_at) -> list[tuple[uuid.UUID, str, str]]:
    """An incident record was written: tell the people who run the patient's company (its
    supervisors and managers), or, without a company, the patient's other caregivers.
    Who, when and how serious only: what happened stays in the record (health information)."""
    from zoneinfo import ZoneInfo

    from app.db.models import CareLink

    leaders = company_supervisors(db, patient.organization_id)
    if leaders:
        people = [p for p in leaders if p.id != author.id]
    else:
        people = list(db.scalars(select(User).join(CareLink, CareLink.caregiver_id == User.id).where(
            CareLink.patient_id == patient.id, CareLink.status == "active",
            User.is_active.is_(True), User.id != author.id)))
    when = occurred_at.astimezone(ZoneInfo(patient.timezone)).strftime("%d %b, %H:%M")
    how = f"a {severity} incident" if severity else "an incident"
    who = patient.name if author.id == patient.id else author.name
    return add(db, people, INCIDENT, f"Incident recorded for {patient.name}",
               f"{who} recorded {how} for {patient.name} ({when}, {patient.timezone} time). "
               f"Open {patient.name}'s records to read it.", author, patient)
