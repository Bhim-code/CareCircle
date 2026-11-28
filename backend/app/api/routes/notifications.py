"""Your notifications, for the admin panel and the app.

GET /notifications           newest first (at most 50), with how many are unread
POST /notifications/{id}/read
POST /notifications/read-all
WS   /notifications/live      rings as soon as a new notification is saved (see services/live.py)
"""

import asyncio
import contextlib
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, WebSocket, WebSocketDisconnect
from starlette.concurrency import run_in_threadpool
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, _session_is_live, current_user, user_from_token
from app.core.errors import ApiError
from app.core.security import utcnow
from app.db.models import CareLink, Notification, User
from app.db.session import _session_factory, get_db
from app.schemas.base import CamelModel
from app.schemas.common import UtcDateTime
from app.services import live as live_updates

router = APIRouter(prefix="/notifications", tags=["notifications"])


class NotificationOut(CamelModel):
    id: uuid.UUID
    kind: str
    title: str
    body: str
    # Whom it is about (e.g. the caregiver whose permissions changed), if anyone.
    about_user_id: uuid.UUID | None = None
    actor_name: str | None = None
    created_at: UtcDateTime
    read_at: UtcDateTime | None = None


class NotificationsOut(CamelModel):
    unread: int
    items: list[NotificationOut]


@router.get("", response_model=NotificationsOut)
def list_notifications(me: CurrentUser = Depends(current_user), db: Session = Depends(get_db),
                       limit: Annotated[int, Query(ge=1, le=50)] = 50,
                       unread_only: Annotated[bool, Query(alias="unreadOnly")] = False) -> NotificationsOut:
    query = (select(Notification, User.name).outerjoin(User, User.id == Notification.actor_id)
             .where(Notification.user_id == me.id))
    if unread_only:
        query = query.where(Notification.read_at.is_(None))
    rows = db.execute(query.order_by(Notification.created_at.desc(), Notification.id.desc()).limit(limit)).all()
    unread = db.scalar(select(func.count()).where(Notification.user_id == me.id,
                                                  Notification.read_at.is_(None))) or 0
    return NotificationsOut(unread=unread, items=[
        NotificationOut(id=n.id, kind=n.kind, title=n.title, body=n.body, about_user_id=n.about_user_id,
                        actor_name=name, created_at=n.created_at, read_at=n.read_at) for n, name in rows])


@router.post("/read-all", status_code=204)
def read_all(me: CurrentUser = Depends(current_user), db: Session = Depends(get_db)) -> Response:
    db.execute(update(Notification).where(Notification.user_id == me.id, Notification.read_at.is_(None))
               .values(read_at=utcnow()))
    live_updates.person_changed(db, me.id)  # other open tabs update their bell
    db.commit()
    return Response(status_code=204)


@router.post("/{notification_id}/read", status_code=204)
def read_one(notification_id: uuid.UUID, me: CurrentUser = Depends(current_user),
             db: Session = Depends(get_db)) -> Response:
    note = db.get(Notification, notification_id)
    if note is None or note.user_id != me.id:
        raise ApiError(404)
    if note.read_at is None:
        note.read_at = utcnow()
        db.commit()
    return Response(status_code=204)


# --- live -----------------------------------------------------------------------

# A browser cannot put an Authorization header on a WebSocket, and a token in the URL would
# end up in server logs, so the page sends its access token as the first message.
SIGN_IN_WITHIN_SECONDS = 10
# How often the server says "still here", and checks the person is still signed in.
PING_SECONDS = 25
NOT_SIGNED_IN = 4401  # close code: sign in again (like HTTP 401)
TOO_MANY = 4429


def _signed_in(token: str) -> tuple[uuid.UUID, uuid.UUID, uuid.UUID | None, str] | None:
    with _session_factory()() as db:
        me = user_from_token(db, token)
        return (me.id, me.session_family, me.user.organization_id, me.role) if me else None


STAFF_ROLES = ("supervisor", "manager", "admin")


def _follows(user_id: uuid.UUID, role: str) -> frozenset[uuid.UUID]:
    """Whose news a client's or caregiver's app gets, besides their own: a caregiver's that of
    the clients they are actively linked to. Staff follow their company instead."""
    if role != "caregiver":
        return frozenset()
    with _session_factory()() as db:
        return frozenset(db.scalars(select(CareLink.patient_id).where(
            CareLink.caregiver_id == user_id, CareLink.status == "active")))


def _still_signed_in(user_id: uuid.UUID, family: uuid.UUID) -> bool:
    """The access token was checked when the socket opened; it expires within minutes while
    the socket stays open, so afterwards check the sign-in itself: not signed out, account on."""
    with _session_factory()() as db:
        user = db.get(User, user_id)
        return bool(user and user.is_active and _session_is_live(db, family, utcnow()))


@router.websocket("/live")
async def live(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        first = await asyncio.wait_for(websocket.receive_json(), SIGN_IN_WITHIN_SECONDS)
        token = first.get("token") if isinstance(first, dict) else None
    except (asyncio.TimeoutError, ValueError, WebSocketDisconnect):
        token = None
    who = await run_in_threadpool(_signed_in, token) if isinstance(token, str) else None
    if who is None:
        await websocket.close(code=NOT_SIGNED_IN)
        return
    user_id, family, company_id, role = who
    hub = websocket.app.state.hub
    staff = role in STAFF_ROLES
    follows = frozenset() if staff else await run_in_threadpool(_follows, user_id, role)
    # Admins see every company's pages; other staff only their own company's; clients and
    # caregivers only their own people's news (see services/live.py).
    feed = hub.join(user_id, company_id, sees_all=role == "admin", staff=staff, follows=follows)
    if feed is None:
        await websocket.close(code=TOO_MANY)
        return
    receiving = asyncio.ensure_future(websocket.receive_text())
    try:
        await websocket.send_json({"type": "ready"})
        while True:
            waiting = asyncio.ensure_future(feed.ready.wait())
            done, _ = await asyncio.wait({receiving, waiting}, timeout=PING_SECONDS,
                                         return_when=asyncio.FIRST_COMPLETED)
            if receiving in done:
                waiting.cancel()
                receiving.result()  # raises WebSocketDisconnect when the page closed
                receiving = asyncio.ensure_future(websocket.receive_text())  # ignore what it said
                continue
            if waiting in done:
                if feed.links_changed:  # a caregiver was linked or unlinked: follow the new set
                    feed.links_changed = False
                    feed.follow(await run_in_threadpool(_follows, user_id, role))
                topics = feed.take()
                if topics:
                    await websocket.send_json({"type": "changed", "topics": topics})
                continue
            waiting.cancel()
            if not await run_in_threadpool(_still_signed_in, user_id, family):
                await websocket.close(code=NOT_SIGNED_IN)
                return
            await websocket.send_json({"type": "ping"})
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        receiving.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await receiving
        hub.leave(feed)
