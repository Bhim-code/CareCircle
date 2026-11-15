"""Issue 8: private photo storage with expiring links.

Files live in PHOTO_DIR under random names and are never served as a folder.
The only way to fetch one is a link signed with the server's secret that stops
working after PHOTO_LINK_MINUTES. Links are only handed out to people who are
allowed to read the record the photo belongs to, at the moment they read it.
"""

import hashlib
import hmac
import logging
import re
import time
import uuid
from pathlib import Path

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import utcnow
from app.db.models import EntryPhoto

logger = logging.getLogger("carecircle.photos")

MAX_BYTES = 5 * 1024 * 1024
_SIGNATURES = {
    b"\xff\xd8\xff": ("image/jpeg", ".jpg"),
    b"\x89PNG\r\n\x1a\n": ("image/png", ".png"),
}
_URI_ID = re.compile(r"/files/photos/([0-9a-fA-F-]{36})(?:\?|$)")


def sniff_type(data: bytes) -> tuple[str, str] | None:
    """Trust the bytes, not the file name or the Content-Type the phone sent."""
    for magic, kind in _SIGNATURES.items():
        if data.startswith(magic):
            return kind
    return None


def photo_dir() -> Path:
    path = get_settings().photo_dir
    path.mkdir(parents=True, exist_ok=True)
    return path


def save(db: Session, uploader_id: uuid.UUID, data: bytes, content_type: str, ext: str) -> EntryPhoto:
    key = f"{uuid.uuid4().hex}{ext}"
    (photo_dir() / key).write_bytes(data)
    photo = EntryPhoto(uploaded_by=uploader_id, content_type=content_type, size_bytes=len(data),
                       storage_key=key)
    db.add(photo)
    db.flush()
    return photo


def file_path(photo: EntryPhoto) -> Path:
    return photo_dir() / photo.storage_key


def _signature(photo_id: str, expires: int) -> str:
    key = hashlib.sha256(b"photo-links:" + get_settings().jwt_secret.encode()).digest()
    return hmac.new(key, f"{photo_id}:{expires}".encode(), hashlib.sha256).hexdigest()


def sign(value: str, expires: int) -> str:
    """HMAC signature for an expiring link (shared by photos and documents)."""
    return _signature(value, expires)


def signature_ok_for(value: str, expires: int, sig: str) -> bool:
    if expires < time.time():
        return False
    return hmac.compare_digest(_signature(value, expires), sig)


def signed_uri(photo_id: uuid.UUID) -> str:
    settings = get_settings()
    expires = int(time.time()) + settings.photo_link_minutes * 60
    path = f"/files/photos/{photo_id}?expires={expires}&sig={_signature(str(photo_id), expires)}"
    return settings.public_base_url.rstrip("/") + path


def signature_ok(photo_id: uuid.UUID, expires: int, sig: str) -> bool:
    if expires < time.time():
        return False
    return hmac.compare_digest(_signature(str(photo_id), expires), sig)


def id_from_uri(uri: str) -> uuid.UUID | None:
    match = _URI_ID.search(uri)
    try:
        return uuid.UUID(match.group(1)) if match else None
    except ValueError:
        return None


def remove(db: Session, photo: EntryPhoto) -> None:
    path = file_path(photo)
    db.delete(photo)
    path.unlink(missing_ok=True)


def cleanup(db: Session, older_than_hours: int = 24) -> int:
    """Job: delete photos never attached to a record, and files whose row is gone."""
    cutoff = utcnow().timestamp() - older_than_hours * 3600
    removed = 0
    for photo in db.scalars(select(EntryPhoto).where(EntryPhoto.entry_id.is_(None))):
        if photo.created_at.timestamp() < cutoff:
            file_path(photo).unlink(missing_ok=True)
            db.execute(delete(EntryPhoto).where(EntryPhoto.id == photo.id))
            removed += 1
    db.commit()
    known = set(db.scalars(select(EntryPhoto.storage_key)))
    for path in photo_dir().iterdir():
        if path.is_file() and path.name not in known and path.stat().st_mtime < cutoff:
            path.unlink(missing_ok=True)
            removed += 1
    return removed


# --- profile photos ------------------------------------------------------------
# Stored next to record photos under profiles/, served only through signed links.

def profile_dir() -> Path:
    path = photo_dir() / "profiles"
    path.mkdir(parents=True, exist_ok=True)
    return path


def save_profile_photo(data: bytes, ext: str) -> str:
    key = f"{uuid.uuid4().hex}{ext}"
    (profile_dir() / key).write_bytes(data)
    return key


def remove_profile_photo(key: str | None) -> None:
    if key:
        (profile_dir() / key).unlink(missing_ok=True)


def signed_profile_uri(user_id: uuid.UUID, key: str) -> str:
    settings = get_settings()
    expires = int(time.time()) + settings.photo_link_minutes * 60
    sig = _signature(f"profile:{user_id}:{key}", expires)
    return settings.public_base_url.rstrip("/") + \
        f"/files/profile-photos/{user_id}?v={key}&expires={expires}&sig={sig}"


# --- company logos -------------------------------------------------------------
# Stored under logos/. Decoded and saved again as a PNG no larger than LOGO_MAX_SIDE, which
# proves it is an image, removes hidden metadata and keeps it small.

LOGO_MAX_BYTES = 2 * 1024 * 1024
LOGO_MAX_SIDE = 512


def logo_dir() -> Path:
    path = photo_dir() / "logos"
    path.mkdir(parents=True, exist_ok=True)
    return path


def clean_logo(data: bytes, max_side: int = LOGO_MAX_SIDE) -> bytes:
    """A PNG version of an uploaded JPEG or PNG logo. ValueError if it is not one."""
    import io

    from PIL import Image, UnidentifiedImageError

    if sniff_type(data) is None:
        raise ValueError("type")
    try:
        with Image.open(io.BytesIO(data)) as image:
            if image.width * image.height > 25_000_000:
                raise ValueError("size")
            image.load()
            image = image.convert("RGBA")
            image.thumbnail((max_side, max_side))
            out = io.BytesIO()
            image.save(out, format="PNG", optimize=True)
            return out.getvalue()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise ValueError("unreadable") from None


def save_logo(png: bytes) -> str:
    key = f"{uuid.uuid4().hex}.png"
    (logo_dir() / key).write_bytes(png)
    return key


def remove_logo(key: str | None) -> None:
    if key:
        (logo_dir() / key).unlink(missing_ok=True)


def company_brand(db: Session, organization_id: uuid.UUID | None):
    """The company's name and logo link for a signed-in member (None without a company)."""
    from app.db.models import Organization
    from app.schemas.auth import CompanyBrandOut

    org = db.get(Organization, organization_id) if organization_id else None
    if org is None:
        return None
    return CompanyBrandOut(id=org.id, name=org.name, logo_uri=signed_logo_uri(org.id, org.logo_key))


def signed_logo_uri(organization_id: uuid.UUID, key: str | None) -> str | None:
    if not key:
        return None
    settings = get_settings()
    expires = int(time.time()) + settings.photo_link_minutes * 60
    sig = _signature(f"logo:{organization_id}:{key}", expires)
    return settings.public_base_url.rstrip("/") + \
        f"/files/logos/{organization_id}?v={key}&expires={expires}&sig={sig}"


def logo_signature_ok(organization_id: uuid.UUID, key: str, expires: int, sig: str) -> bool:
    if expires < time.time():
        return False
    return hmac.compare_digest(_signature(f"logo:{organization_id}:{key}", expires), sig)


def profile_signature_ok(user_id: uuid.UUID, key: str, expires: int, sig: str) -> bool:
    if expires < time.time():
        return False
    return hmac.compare_digest(_signature(f"profile:{user_id}:{key}", expires), sig)
