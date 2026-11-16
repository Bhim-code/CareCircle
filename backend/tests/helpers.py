"""Shortcuts for tests: make people, sign them in, call the API as them."""

from dataclasses import dataclass

from fastapi.testclient import TestClient

from app.cli import create_staff

PASSWORD = "correct-horse-1"


@dataclass
class Person:
    id: str
    email: str
    name: str
    role: str
    access_token: str
    refresh_token: str

    @property
    def auth(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.access_token}"}


def _person(body: dict) -> Person:
    user = body["user"]
    return Person(user["id"], user["email"], user["name"], user["role"],
                  body["accessToken"], body["refreshToken"])


def sign_up(client: TestClient, name: str, role: str, email: str | None = None,
            timezone: str = "UTC") -> Person:
    email = email or f"{name.lower().replace(' ', '.')}@test.example"
    response = client.post("/auth/sign-up", json={"name": name, "email": email, "password": PASSWORD,
                                                  "role": role, "timezone": timezone})
    assert response.status_code == 201, response.text
    person = _person(response.json())
    give_role(person.email, role)  # what a supervisor would do; tokens stay valid
    person.role = role
    return person


def give_role(email: str, kind: str) -> None:
    """Test shortcut: give someone the built-in role of a kind, straight in the database."""
    from sqlalchemy import text
    from app.db.session import get_engine
    with get_engine().begin() as connection:
        connection.execute(text(
            "UPDATE users SET role = CAST(:k AS varchar), requested_role = NULL, "
            "role_id = (SELECT id FROM roles WHERE is_system AND kind = CAST(:k AS varchar)) "
            "WHERE email = :e"),
            {"k": kind, "e": email.lower()})


def sign_in(client: TestClient, email: str, password: str = PASSWORD) -> Person:
    response = client.post("/auth/sign-in", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return _person(response.json())


def staff(client: TestClient, role: str, name: str | None = None,
          organization: str | None = "Harbour Care") -> Person:
    """The platform owner (admin) is global; managers and supervisors get a company (created if needed)."""
    from sqlalchemy import func, select
    from sqlalchemy.orm import Session

    from app.cli import create_org
    from app.db.models import Organization
    from app.db.session import get_engine

    name = name or role.title()
    email = f"{role}.{name.lower().replace(' ', '.')}@test.example"
    org = organization if role in ("supervisor", "manager") else None
    if org:
        with Session(get_engine()) as db:
            exists = db.scalar(select(Organization.id).where(func.lower(Organization.name) == org.lower()))
        if not exists:
            create_org(org)
    create_staff(email, name, role, PASSWORD, organization=org)
    return sign_in(client, email)


def join_company(person: "Person", organization: str = "Harbour Care") -> None:
    from app.cli import set_company
    set_company(person.email, organization)


def link(client: TestClient, patient: Person, caregiver: Person) -> str:
    """Link a patient and a caregiver. Returns the link id.
    Without a company: the patient invites by email and the caregiver accepts (the app).
    In a company, patients cannot invite: the link is made directly, as a supervisor would."""
    invite = client.post("/care-links/invitations", json={"email": caregiver.email}, headers=patient.auth)
    if invite.status_code == 403 and invite.json()["error"]["code"] == "linked_by_supervisor":
        import uuid

        from sqlalchemy.orm import Session

        from app.core.security import utcnow
        from app.db.models import CareLink
        from app.db.session import get_engine

        with Session(get_engine()) as db:
            row = CareLink(patient_id=uuid.UUID(patient.id), caregiver_id=uuid.UUID(caregiver.id),
                           invited_email=caregiver.email, status="active", accepted_at=utcnow())
            db.add(row)
            db.commit()
            return str(row.id)
    assert invite.status_code == 201, invite.text
    link_id = invite.json()["id"]
    accepted = client.post(f"/care-links/invitations/{link_id}/accept", headers=caregiver.auth)
    assert accepted.status_code == 200, accepted.text
    return link_id
