"""The demo seeders load and can be run again (they are what a demo starts from)."""

import pytest
from sqlalchemy import func, select

from app.db.models import CareTask, Medicine, Reminder, ShiftNote, User


@pytest.fixture
def seeded(client, monkeypatch, db):
    from app import seed, seed_care_records, seed_more_demo
    for module in (seed, seed_care_records, seed_more_demo):
        monkeypatch.setattr(module, "hash_password", lambda _: "not-a-real-hash")
    seed.seed()
    return db


def test_the_demo_loads_with_clients_medicines_and_notes(seeded):
    db = seeded
    clients = db.scalars(select(User.name).where(User.role == "patient")).all()
    assert {"Ana Patient", "Bob Fisher", "Margaret O'Neill", "Joseph Walsh", "Priya Sharma", "Elsie Hart"} <= set(clients)
    assert db.scalar(select(func.count()).select_from(Medicine)) >= 20
    assert db.scalar(select(func.count()).select_from(ShiftNote)) > 100
    assert db.scalar(select(func.count()).select_from(CareTask)) >= 20
    team = db.scalars(select(User).where(User.email.like("team.%"))).all()
    assert len(team) == 8 and all(u.initials and u.signature for u in team)
    assert len({u.initials for u in team}) == 8  # unique
    assert {"SR", "SRI"} <= {u.initials for u in team}


def test_running_again_adds_nothing_twice(seeded):
    from app.seed_more_demo import seed_more_demo
    db = seeded
    before = (db.scalar(select(func.count()).select_from(Medicine)), db.scalar(select(func.count()).select_from(Reminder)))
    seed_more_demo()
    db.expire_all()
    after = (db.scalar(select(func.count()).select_from(Medicine)), db.scalar(select(func.count()).select_from(Reminder)))
    assert after == before
