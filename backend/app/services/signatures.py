"""How people sign records: initials and a typed signature.

- Initials come from the first and last name ("Urmila Khadka" -> "UK"). They are unique in a
  company, so each set on a medicine sheet points to one person: when "SR" is taken, the next
  person gets a letter more from their last name ("Sam Rivera" -> "SRI").
- A person sets their signature once (the app asks before their first signed record). After
  that only a supervisor or manager of their company changes it (shiftnotes.correct).
- Old records keep the signature they were signed with.
"""

import re
import unicodedata
import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.core.security import utcnow
from app.db.models import User

_LETTERS = re.compile(r"[^A-Za-z]")


def _ascii_letters(text: str) -> str:
    """'Ñoño-Pérez' -> 'NonoPerez'."""
    return _LETTERS.sub("", unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode())


def _candidates(name: str):
    """Initials to try for a name, best first."""
    words = [w for w in (_ascii_letters(p) for p in name.split()) if w] or ["X"]
    first, last = words[0].upper(), words[-1].upper()
    if len(words) == 1:
        yield first[:2]
        for ch in first[2:]:
            yield (first[:2] + ch)[:4]
    else:
        base = first[0] + last[0]
        yield base
        for ch in last[1:]:  # Sam Rivera: SRI, SRV, SRE ...
            yield base + ch
        for ch in first[1:]:  # then from the first name
            yield (first[0] + ch + last[0])
    for ch in "ABCDEFGHIJKLMNOPQRSTUVWXYZ":  # last resort
        yield first[0] + last[0] + ch + "X" if len(words) > 1 else first[:2] + ch + "X"


def taken_initials(db: Session, organization_id: uuid.UUID | None, except_id: uuid.UUID | None = None) -> set[str]:
    if organization_id is None:
        return set()
    query = select(func.upper(User.initials)).where(User.organization_id == organization_id,
                                                     User.initials.is_not(None))
    if except_id is not None:
        query = query.where(User.id != except_id)
    return set(db.scalars(query))


def suggest(name: str, taken: set[str]) -> str:
    for option in _candidates(name):
        if option not in taken:
            return option
    raise AssertionError("no initials left")  # pragma: no cover - 26 fallbacks always leave one


def initials_of(db: Session, people: list[User]) -> dict[uuid.UUID, str]:
    """Initials for records and exports: the saved ones, or (for people who have not set
    theirs yet) the ones they would get, still unique in each company."""
    out: dict[uuid.UUID, str] = {}
    by_company: dict[uuid.UUID | None, list[User]] = {}
    for person in people:
        if person.initials:
            out[person.id] = person.initials.upper()
        else:
            by_company.setdefault(person.organization_id, []).append(person)
    for company, members in by_company.items():
        taken = taken_initials(db, company)
        for person in sorted(members, key=lambda p: (p.name.lower(), str(p.id))):
            out[person.id] = suggest(person.name, taken)
            if company is not None:
                taken.add(out[person.id])
    return out


def signature_of(person: User) -> str:
    return person.signature or person.name


def _clean(initials: str, signature: str, db: Session, person: User) -> tuple[str, str]:
    initials = initials.strip().upper()
    signature = " ".join(signature.split())
    if not re.fullmatch(r"[A-Z]{1,4}", initials):
        raise ApiError(422, fields={"initials": "Use 1 to 4 letters, A to Z."})
    if not 2 <= len(signature) <= 60:
        raise ApiError(422, fields={"signature": "Use 2 to 60 characters."})
    taken = taken_initials(db, person.organization_id, except_id=person.id)
    if initials in taken:
        raise ApiError(409, f"{initials} is already used by someone else in your company.",
                       code="initials_taken", fields={"initials": f"Try {suggest(person.name, taken)}."})
    return initials, signature


def set_own(db: Session, person: User, initials: str, signature: str) -> None:
    """The person sets their signature: once. The caller commits."""
    if person.signature_set_at is not None:
        raise ApiError(409, "Your signature is already set. Ask your supervisor to change it.",
                       code="signature_locked")
    person.initials, person.signature = _clean(initials, signature, db, person)
    person.signature_set_at = utcnow()


def set_by_leader(db: Session, person: User, initials: str, signature: str) -> dict:
    """A supervisor or manager changes someone's signature. Returns the old values (for the
    history). The caller checks who may do it, and commits."""
    before = {"initials": person.initials, "signature": person.signature}
    person.initials, person.signature = _clean(initials, signature, db, person)
    person.signature_set_at = person.signature_set_at or utcnow()
    return before


def require_signed(person: User) -> None:
    """Records are signed: someone without a signature is asked to set one first."""
    if person.signature_set_at is None:
        raise ApiError(409, "Set your initials and signature before signing records.",
                       code="signature_needed")
