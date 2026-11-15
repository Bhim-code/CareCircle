"""Your notifications, for the admin panel and the app.

GET /notifications           newest first (at most 50), with how many are unread
POST /notifications/{id}/read
POST /notifications/read-all
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, current_user
from app.core.errors import ApiError
from app.core.security import utcnow
from app.db.models import Notification, User
from app.db.session import get_db
from app.schemas.base import CamelModel
from app.schemas.common import UtcDateTime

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
