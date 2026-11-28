"""Live updates: the admin panel's bell rings, and its pages refresh, the moment something is saved.

How it works:
- Whenever rows are saved, _after_flush runs pg_notify(CHANNEL, ...) in the same
  transaction: "u:<person>" for a new or read notification, "c:<company>:<topic>" for
  doses, care tasks, records, people, roles or company settings, and "p:<client>:<topic>"
  for one client's own doses, care tasks, records or account ("l:<caregiver>" when a
  caregiver's links change, so their socket reloads whom it follows). PostgreSQL sends it
  only once the transaction commits. It works the same for the API and the jobs program
  (missed-dose alerts), which are separate processes, and for every endpoint, old or new.
- Who hears what: staff (supervisors, managers, the platform owner) get the company news,
  as the admin panel needs. A client's app gets only that client's own news; a caregiver's
  app only the news of the clients they are linked to. Neither gets the rest of the
  company's (it would wake every phone for everyone's doses, and show when they happen).
- Each API process keeps one connection that LISTENs on CHANNEL (Listener, a background
  thread). For each announcement it wakes the matching WebSockets (Hub).
- The socket only says what changed ("notification", "doses", "tasks", "people"); the
  page then reloads it through the normal API, so nothing private travels over the socket
  and the permission checks stay in one place.
The admin panel still checks every 30 seconds too, in case the socket is down, and the
app reloads when it comes back to the screen.
"""

import asyncio
import logging
import threading
import uuid
from collections import defaultdict

import psycopg
from sqlalchemy import event, func, inspect, select
from sqlalchemy.orm import Session

logger = logging.getLogger("carecircle.live")

CHANNEL = "carecircle_notifications"
# One person rarely has more than a few tabs open; this stops one account holding hundreds.
MAX_SOCKETS_PER_PERSON = 10
# What can change. "notification" goes to one person; the rest to everyone watching a company
# ("roles" are shared by every company).
TOPICS = ("notification", "doses", "tasks", "records", "people", "roles", "company")
# Company news that clients and caregivers still get: shared settings that change what they
# may do. Everything about other people stays with staff.
SHARED_TOPICS = ("roles", "company")
# Topics announced to the client themselves (and their caregivers) too.
PERSONAL_TOPICS = ("doses", "tasks", "records", "people")

# Which saved rows change which part of the admin panel. Anything saved through the ORM, by
# any endpoint or by the jobs program, is announced automatically (see _after_flush), so a
# new endpoint needs nothing extra. Left out on purpose: the access log, sign-in sessions,
# preferences and push tokens (written while just looking around; announcing them would make
# open pages reload because someone opened a page).
TOPIC_OF_MODEL = {
    "Reminder": "doses", "Medicine": "doses",
    "CareTask": "tasks", "TaskCompletion": "tasks",
    "RecordEntry": "records", "EntryPhoto": "records", "HealthDocument": "records", "ShiftNote": "records",
    "User": "people", "UserProfile": "people", "CareLink": "people",
    "UserPermission": "people", "UserPermissionRevocation": "people",
    "Role": "roles", "RolePermission": "roles",
    "Organization": "company",
}


def person_changed(db: Session, user_id: uuid.UUID) -> None:
    """For bulk SQL updates that skip the ORM (e.g. "mark all as read"): announce by hand."""
    _send(db.connection(), f"u:{user_id}")


def _send(connection, payload: str) -> None:
    connection.execute(select(func.pg_notify(CHANNEL, payload)))


def _after_flush(session: Session, _context) -> None:
    """Announce what this flush changed. pg_notify is part of the transaction: it is sent
    when the transaction commits, and dropped if it rolls back."""
    from app.db.models import User  # here, to keep models free of this module

    changed = [o for o in session.new] + [o for o in session.deleted] + [
        o for o in session.dirty if session.is_modified(o, include_collections=False)]
    payloads: set[str] = set()
    people: dict[uuid.UUID, set[str]] = defaultdict(set)  # whose company to look up -> topics
    for obj in changed:
        name = type(obj).__name__
        if name == "Notification":
            payloads.add(f"u:{obj.user_id}")
            continue
        topic = TOPIC_OF_MODEL.get(name)
        if topic is None:
            continue
        if name == "CareLink":
            # The caregiver's socket reloads whom it follows; both apps refresh their people.
            for person in (obj.caregiver_id, *inspect(obj).attrs.caregiver_id.history.deleted):
                if person is not None:
                    payloads.add(f"l:{person}")
                    payloads.add(f"p:{person}:{topic}")
        if name == "Organization":
            payloads.add(f"c:{obj.id}:{topic}")
        elif name in ("Role", "RolePermission"):
            payloads.add(f"c:*:{topic}")
        elif name == "User":
            # Their company now, and the one they left, if it just changed.
            history = inspect(obj).attrs.organization_id.history
            for company in {obj.organization_id, *history.deleted}:
                payloads.add(f"c:{company or '-'}:{topic}")
            payloads.add(f"p:{obj.id}:{topic}")  # their own app: e.g. a new role
        else:
            person = getattr(obj, "patient_id", None) or getattr(obj, "user_id", None)
            if person is not None:
                people[person].add(topic)
                if topic in PERSONAL_TOPICS:
                    payloads.add(f"p:{person}:{topic}")
    if people:
        rows = session.connection().execute(
            select(User.id, User.organization_id).where(User.id.in_(list(people)))).all()
        for person_id, company in rows:
            for topic in people[person_id]:
                payloads.add(f"c:{company or '-'}:{topic}")
    for payload in sorted(payloads):
        _send(session.connection(), payload)


event.listen(Session, "after_flush", _after_flush)


class Feed:
    """One open socket: the topics that changed since it last sent, and a wake-up.

    staff: gets the company news (the admin panel). Otherwise only the news of `follows`
    (a client: themselves; a caregiver: their linked clients), plus SHARED_TOPICS.
    links_changed: the caregiver's links changed; the socket reloads `follows`."""

    def __init__(self, user_id: uuid.UUID, company_id: uuid.UUID | None, sees_all: bool,
                 staff: bool = True, follows: frozenset[uuid.UUID] = frozenset()) -> None:
        self.user_id, self.company_id, self.sees_all = user_id, company_id, sees_all
        self.staff = staff or sees_all
        self.follows: frozenset[str] = frozenset()
        self.follow(follows)
        self.links_changed = False
        self.pending: set[str] = set()
        self.ready = asyncio.Event()

    def follow(self, people: frozenset[uuid.UUID]) -> None:
        """Always themselves too: their own account's news reaches their own app."""
        self.follows = frozenset(str(p) for p in {*people, self.user_id})

    def push(self, topic: str) -> None:
        self.pending.add(topic)
        self.ready.set()

    def take(self) -> list[str]:
        topics, self.pending = sorted(self.pending), set()
        self.ready.clear()
        return topics


class Hub:
    """The open sockets of this API process. Used only on the event loop."""

    def __init__(self) -> None:
        self._feeds: set[Feed] = set()

    def join(self, user_id: uuid.UUID, company_id: uuid.UUID | None, sees_all: bool,
             staff: bool = True, follows: frozenset[uuid.UUID] = frozenset()) -> Feed | None:
        if sum(f.user_id == user_id for f in self._feeds) >= MAX_SOCKETS_PER_PERSON:
            return None
        feed = Feed(user_id, company_id, sees_all, staff, follows)
        self._feeds.add(feed)
        return feed

    def leave(self, feed: Feed) -> None:
        self._feeds.discard(feed)

    def deliver(self, payload: str) -> None:
        """payload: "u:<person>", "c:<company or - or *>:<topic>", "p:<client>:<topic>"
        or "l:<caregiver>"."""
        kind, _, rest = payload.partition(":")
        if kind == "u":
            for feed in self._feeds:
                if str(feed.user_id) == rest:
                    feed.push("notification")
        elif kind == "l":
            for feed in self._feeds:
                if str(feed.user_id) == rest and not feed.staff:
                    feed.links_changed = True
                    feed.ready.set()
        elif kind == "p":
            person, _, topic = rest.partition(":")
            if topic not in TOPICS:
                return
            for feed in self._feeds:
                if not feed.staff and person in feed.follows:
                    feed.push(topic)
        elif kind == "c":
            company, _, topic = rest.partition(":")
            if topic not in TOPICS:
                return
            for feed in self._feeds:
                if not feed.staff and topic not in SHARED_TOPICS:
                    continue  # clients and caregivers hear about their own people only
                if (company == "*" or feed.sees_all
                        or (feed.company_id is not None and str(feed.company_id) == company)):
                    feed.push(topic)

    def count(self, user_id: uuid.UUID) -> int:
        return sum(f.user_id == user_id for f in self._feeds)


def _plain_url(url: str) -> str:
    """SQLAlchemy's postgresql+psycopg:// URL, as psycopg itself wants it."""
    return url.replace("postgresql+psycopg://", "postgresql://", 1)


class Listener(threading.Thread):
    """LISTENs for announcements and hands them to the hub on the event loop.
    Reconnects on its own (waiting up to 30 seconds between tries) if the database goes away."""

    def __init__(self, hub: Hub, loop: asyncio.AbstractEventLoop, database_url: str) -> None:
        super().__init__(name="notification-listener", daemon=True)
        self.hub, self.loop, self.url = hub, loop, _plain_url(database_url)
        self.stopping = threading.Event()
        self.listening = threading.Event()

    def run(self) -> None:
        delay = 1.0
        while not self.stopping.is_set():
            try:
                with psycopg.connect(self.url, autocommit=True, connect_timeout=3) as conn:
                    conn.execute(f"LISTEN {CHANNEL}")
                    self.listening.set()
                    delay = 1.0
                    while not self.stopping.is_set():
                        for note in conn.notifies(timeout=1.0):
                            self._deliver(note.payload)
            except Exception as exc:  # noqa: BLE001 - keep trying; the 30-second check covers the gap
                self.listening.clear()
                if self.stopping.is_set():
                    break
                logger.warning("Live notifications paused (%s); retrying in %.0fs",
                               type(exc).__name__, delay)
                self.stopping.wait(delay)
                delay = min(delay * 2, 30.0)
        self.listening.clear()

    def _deliver(self, payload: str) -> None:
        try:
            self.loop.call_soon_threadsafe(self.hub.deliver, payload)
        except RuntimeError:  # the loop has closed: the API is shutting down
            self.stopping.set()

    def stop(self) -> None:
        self.stopping.set()
