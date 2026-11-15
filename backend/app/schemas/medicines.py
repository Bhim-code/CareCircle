import re
import uuid
from datetime import date
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, field_validator, model_validator

from app.schemas.base import CamelModel
from app.schemas.common import PersonOut, UtcDateTime

Dosage = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]

_TIME = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class MedicineIn(CamelModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    # Free text, e.g. "500 mg, 1 tablet with food". Optional.
    dosage: Dosage | None = None
    # Local times in the patient's time zone, "HH:MM", 24-hour.
    times: Annotated[list[str], Field(min_length=1, max_length=12)]
    start_date: date
    end_date: date | None = None

    @field_validator("times")
    @classmethod
    def _valid_times(cls, value: list[str]) -> list[str]:
        for item in value:
            if not _TIME.match(item):
                raise ValueError("Use 24-hour times like 08:00 or 20:30.")
        if len(set(value)) != len(value):
            raise ValueError("Each time can appear only once.")
        return sorted(value)

    @model_validator(mode="after")
    def _dates_in_order(self) -> "MedicineIn":
        if self.end_date is not None and self.end_date < self.start_date:
            raise ValueError("endDate cannot be before startDate.")
        return self


class MedicineAppIn(MedicineIn):
    """From the app: a caregiver adds a medicine for a linked patient (patientId needed
    when they have more than one)."""

    patient_id: uuid.UUID | None = None


class MedicineChangeIn(CamelModel):
    """Change the dosage text. Times and dates are changed by stopping and adding again,
    so past doses keep the schedule they had."""

    dosage: Dosage | None


class MedicineOut(CamelModel):
    id: uuid.UUID
    patient_id: uuid.UUID
    name: str
    dosage: str | None = None
    times: list[str]
    start_date: date
    end_date: date | None
    # Addition: when it was stopped (null while active).
    stopped_at: UtcDateTime | None = None
    added_by: PersonOut | None = None


class ReminderOut(CamelModel):
    """The contract shape plus additions: patientId and patientName (who the dose is for,
    useful for caregivers), skipped, and status worked out by the server."""

    id: uuid.UUID
    medicine_name: str
    dosage: str | None = None
    scheduled_at: UtcDateTime
    acknowledged: bool
    skipped: bool
    status: Literal["upcoming", "due", "taken", "skipped", "missed"]
    patient_id: uuid.UUID
    patient_name: str
