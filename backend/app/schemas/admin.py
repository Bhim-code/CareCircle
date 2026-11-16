import uuid
from datetime import date
from typing import Annotated, Generic, Literal, TypeVar

from pydantic import Field, StringConstraints, field_validator

from app.schemas.base import CamelModel
from app.schemas.common import PersonOut, PersonWithEmailOut, UtcDateTime
from app.schemas.auth import CompanyBrandOut, Email

T = TypeVar("T")


class Page(CamelModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


class RemindersToday(CamelModel):
    total: int
    taken: int
    skipped: int = 0
    missed: int
    due: int
    upcoming: int


class CompanyRef(CamelModel):
    id: uuid.UUID
    name: str


class Shift(CamelModel):
    """A care shift in local time, "HH:MM". It may run past midnight (23:00 to 07:00)."""
    start: Annotated[str, Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]
    end: Annotated[str, Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]


class CompanyOut(CompanyRef):
    # "company" (made by the platform owner) or "family" (a family group made at sign-up).
    kind: str = "company"
    patients: int
    caregivers: int
    supervisors: int
    managers: int = 0
    # A dose not confirmed this many minutes after its time is missed; caregivers are alerted.
    missed_dose_after_minutes: int
    # Supervisors are alerted this many minutes after the caregivers if still not confirmed.
    missed_dose_escalate_after_minutes: int
    # Signed link to the logo (works for a few minutes; fetch again for a new one), or null.
    logo_uri: str | None = None
    # The care shifts caregivers write shift notes for.
    shifts: list[Shift] = []
    created_at: UtcDateTime


class CompanyIn(CamelModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class CompanySettingsIn(CamelModel):
    """Only the fields sent are changed."""
    missed_dose_after_minutes: Annotated[int, Field(ge=1, le=240)] | None = None
    missed_dose_escalate_after_minutes: Annotated[int, Field(ge=0, le=240)] | None = None
    shifts: Annotated[list[Shift], Field(min_length=1, max_length=6)] | None = None

    @field_validator("shifts")
    @classmethod
    def _shifts_make_sense(cls, shifts: list[Shift] | None) -> list[Shift] | None:
        if shifts is None:
            return None
        starts = [s.start for s in shifts]
        if len(set(starts)) != len(starts):
            raise ValueError("Two shifts start at the same time.")
        if any(s.start == s.end for s in shifts):
            raise ValueError("A shift must end at a different time from its start.")
        return sorted(shifts, key=lambda s: s.start)


class DayAdherence(CamelModel):
    day: date
    # Doses whose confirmation window closed that day, and how many of those were confirmed.
    due: int
    taken: int
    rate: float | None


class OverviewOut(CamelModel):
    # The company these numbers cover (a supervisor's own); null = every company (admin).
    company: CompanyRef | None
    patients: int
    caregivers: int
    active_links: int
    reminders_today: RemindersToday
    # Share of doses confirmed out of those that were due, last 7 days. Null if none were due.
    adherence_last_7_days: float | None
    # One point per day for the last 14 days in the requested time zone, today last.
    adherence_trend: list[DayAdherence]
    entries_last_7_days: int


class AdminUserOut(CamelModel):
    id: uuid.UUID
    name: str
    email: str
    # The role's kind (patient | caregiver | supervisor | admin) or "pending".
    role: str
    role_id: uuid.UUID | None = None
    role_name: str | None = None
    # What they asked for at sign-up while pending (a hint only).
    requested_role: str | None = None
    is_active: bool
    timezone: str
    company: CompanyRef | None = None
    photo_uri: str | None = None
    created_at: UtcDateTime
    # How they sign records (null until they set it).
    initials: str | None = None
    signature: str | None = None
    signature_set_at: UtcDateTime | None = None


class CaregiverPatientOut(CamelModel):
    id: uuid.UUID
    name: str
    email: str
    linked_since: UtcDateTime | None
    adherence_last_7_days: float | None


class CaregiverDetailOut(CamelModel):
    caregiver: AdminUserOut
    patients: list[CaregiverPatientOut]
    # Linked patients who belong to another company (names hidden from supervisors).
    other_company_patients: int
    entries_written_last_7_days: int

class AdminMedicineOut(CamelModel):
    id: uuid.UUID
    name: str
    dosage: str | None = None
    times: list[str]
    start_date: date
    end_date: date | None
    stopped_at: UtcDateTime | None


class CareLinkIn(CamelModel):
    """One caregiver (caregiverId), or several at once (caregiverIds)."""
    caregiver_id: uuid.UUID | None = None
    caregiver_ids: Annotated[list[uuid.UUID], Field(max_length=50)] | None = None


class AssignPatientsIn(CamelModel):
    """Assign one caregiver to several patients at once."""
    patient_ids: Annotated[list[uuid.UUID], Field(min_length=1, max_length=50)]


class AssignedOut(CamelModel):
    # Newly assigned, and already assigned before (left as they were).
    assigned: list[PersonOut]
    already: list[PersonOut]


class PatientDetailOut(CamelModel):
    patient: AdminUserOut
    caregivers: list[PersonWithEmailOut]
    medicines: list[AdminMedicineOut]
    adherence_last_7_days: float | None
    entries_total: int
    documents_total: int


class AdminReminderOut(CamelModel):
    id: uuid.UUID
    medicine_name: str
    scheduled_at: UtcDateTime
    acknowledged_at: UtcDateTime | None
    skipped_at: UtcDateTime | None = None
    status: Literal["upcoming", "due", "taken", "skipped", "missed"]


class AdminDocumentOut(CamelModel):
    id: uuid.UUID
    title: str
    category: str
    recorded_on: date | None
    patient_id: uuid.UUID
    file_type: str | None = None
    file_name: str | None = None
    size_bytes: int | None = None
    file_uri: str | None = None
    uploaded_by: PersonOut | None = None
    uploaded_at: UtcDateTime
    deleted_at: UtcDateTime | None = None


class AccessLogOut(CamelModel):
    id: int
    at: UtcDateTime
    viewer: PersonWithEmailOut
    patient: PersonWithEmailOut | None
    action: str
    outcome: Literal["allowed", "denied"]


# --- people, roles and permissions -------------------------------------------

Phone = Annotated[str, StringConstraints(strip_whitespace=True, max_length=30, pattern=r"^[0-9 +()\-.]*$")]


class ProfileFields(CamelModel):
    phone: Phone | None = None
    date_of_birth: date | None = None
    address: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None
    emergency_contact_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None = None
    emergency_contact_phone: Phone | None = None
    notes: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None = None


class PersonCreateIn(ProfileFields):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    email: Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, max_length=254,
                                            pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]
    # null = waiting for a role
    role_id: uuid.UUID | None = None
    # Platform owner only: the company they belong to (e.g. a new company's first manager).
    # Everyone else creates people in their own company.
    organization_id: uuid.UUID | None = None


class PersonUpdateIn(ProfileFields):
    """Send only what changes. Details and email need people.edit, isActive
    people.deactivate, organizationId the platform owner. A supervisor's or manager's email
    is changed only by a manager or the platform owner."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)] | None = None
    # The email they sign in with and get emails at. Both the old and the new address are told.
    email: Email | None = None
    is_active: bool | None = None
    organization_id: uuid.UUID | None = None


class RoleAssignIn(CamelModel):
    role_id: uuid.UUID


class PermissionsIn(CamelModel):
    # Extra permissions on top of the role's.
    permissions: list[Annotated[str, StringConstraints(max_length=60)]]
    # Role permissions taken away from this person. Leave out to keep the current ones.
    revoked: list[Annotated[str, StringConstraints(max_length=60)]] | None = None


class PermissionOut(CamelModel):
    code: str
    group: str
    description: str
    # Where it is used: "web" (admin panel), "mobile" (app) or "both".
    app: Literal["web", "mobile", "both"]


class RoleOut(CamelModel):
    id: uuid.UUID
    name: str
    kind: str
    description: str
    is_system: bool
    permissions: list[str]
    people: int


class RoleIn(CamelModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    kind: Literal["patient", "caregiver", "supervisor"]
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""
    permissions: list[Annotated[str, StringConstraints(max_length=60)]] = []


class RoleUpdateIn(CamelModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)] | None = None
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None
    permissions: list[Annotated[str, StringConstraints(max_length=60)]] | None = None


class ChangeOut(CamelModel):
    at: UtcDateTime
    change: str
    by: PersonWithEmailOut | None
    before: dict | None
    after: dict | None


class ProfileOut(ProfileFields):
    person: AdminUserOut
    role_permissions: list[str]
    extra_permissions: list[str]
    # Role permissions taken away from this person.
    revoked_permissions: list[str] = []
    effective_permissions: list[str]
    # Null if the viewer may change this person's permissions, else why not.
    permissions_locked_reason: str | None = None
    active_links: int
    history: list[ChangeOut]


class StaffMeOut(CamelModel):
    person: AdminUserOut
    permissions: list[str]
    # The person's company with its logo (null for admins and people without a company).
    company: CompanyBrandOut | None = None


class EmailSettingsOut(CamelModel):
    """How CareCircle sends email (from the server's settings). Never the password."""
    configured: bool  # False: emails are only written to the server's log
    host: str
    port: int
    username: str
    password_set: bool
    sender: str
    starttls: bool
    admin_panel_url: str
    password_links: str  # where "choose a password" links in emails go


class EmailTestOut(CamelModel):
    sent: bool
    to: str
    problem: str | None = None
