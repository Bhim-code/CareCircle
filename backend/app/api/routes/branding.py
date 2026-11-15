"""CareCircle's own logo, served by the backend so it can change without a new app release.

- GET /branding (no sign-in, so the app's sign-in screen can show it): the app's name and
  links to the wide logo and the square mark.
- GET /files/branding/{kind}?v=…: the image. Public; the v= part changes with every new
  upload, so apps can keep a copy until the link changes.
- An admin uploads a new image or goes back to the built-in one (app/static/).

Companies' own logos are separate (Company settings, signed links, /me).
"""

from datetime import UTC
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Path as PathParam, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser
from app.api.routes.admin import admin
from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.security import utcnow
from app.db.models import BrandImage
from app.db.session import get_db
from app.schemas.base import CamelModel
from app.schemas.common import UtcDateTime
from app.services import photos

router = APIRouter(tags=["branding"])

APP_NAME = "CareCircle"
STATIC = Path(__file__).resolve().parents[2] / "static"
DEFAULT_FILES = {"logo": STATIC / "carecircle-logo.png", "mark": STATIC / "carecircle-mark.png"}
MAX_SIDE = {"logo": 1600, "mark": 1024}
Kind = Literal["logo", "mark"]


class BrandImageOut(CamelModel):
    uri: str
    custom: bool  # false = the built-in image
    updated_at: UtcDateTime | None = None


class BrandingOut(CamelModel):
    app_name: str
    logo: BrandImageOut  # wide: the symbol and the name
    mark: BrandImageOut  # square: the symbol alone


def _dir() -> Path:
    path = photos.photo_dir() / "branding"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _image_out(kind: str, row: BrandImage | None) -> BrandImageOut:
    version = row.image_key.split(".")[0] if row else "default"
    uri = get_settings().public_base_url.rstrip("/") + f"/files/branding/{kind}?v={version}"
    return BrandImageOut(uri=uri, custom=row is not None,
                         updated_at=row.updated_at.astimezone(UTC) if row else None)


def _branding(db: Session) -> BrandingOut:
    rows = {r.kind: r for r in db.scalars(select(BrandImage))}
    return BrandingOut(app_name=APP_NAME, logo=_image_out("logo", rows.get("logo")),
                       mark=_image_out("mark", rows.get("mark")))


@router.get("/branding", response_model=BrandingOut)
def get_branding(db: Session = Depends(get_db)) -> BrandingOut:
    """No sign-in needed. Fetch when the app starts; the image links change when the logo does."""
    return _branding(db)


@router.get("/files/branding/{kind}", responses={404: {"description": "Unknown kind."}})
def get_brand_image(kind: Annotated[str, PathParam(max_length=10)],
                    v: Annotated[str | None, Query(max_length=100)] = None,
                    db: Session = Depends(get_db)) -> FileResponse:
    if kind not in DEFAULT_FILES:
        raise ApiError(404)
    row = db.get(BrandImage, kind)
    path = _dir() / row.image_key if row else DEFAULT_FILES[kind]
    if not path.is_file():
        path = DEFAULT_FILES[kind]
    # Safe to keep for a day when the link names the current version; otherwise re-check soon.
    current = (row.image_key.split(".")[0] if row else "default") == v
    cache = "public, max-age=86400" if current else "public, max-age=300"
    return FileResponse(path, media_type="image/png", headers={"Cache-Control": cache})


@router.post("/admin/branding/{kind}", response_model=BrandingOut,
             responses={413: {"description": "Larger than 2 MB."},
                        415: {"description": "Not a JPEG or PNG image."}})
async def upload_brand_image(kind: Kind, file: UploadFile = File(...),
                             me: CurrentUser = Depends(admin),
                             db: Session = Depends(get_db)) -> BrandingOut:
    """Admins only. JPEG or PNG up to 2 MB, saved as a PNG (logo at most 1600 px wide,
    mark at most 1024 px)."""
    data = await file.read(photos.LOGO_MAX_BYTES + 1)
    if len(data) > photos.LOGO_MAX_BYTES:
        raise ApiError(413, "The image must be 2 MB or smaller.", fields={"file": "Too large."})
    try:
        png = photos.clean_logo(data, MAX_SIDE[kind])
    except ValueError:
        raise ApiError(415, "The image must be a JPEG or PNG.", fields={"file": "Wrong type."}) from None
    key = photos.save_logo(png)  # random name
    (photos.logo_dir() / key).rename(_dir() / key)
    row = db.get(BrandImage, kind)
    old = row.image_key if row else None
    if row is None:
        row = BrandImage(kind=kind, image_key=key)
        db.add(row)
    row.image_key, row.updated_by, row.updated_at = key, me.id, utcnow()
    db.commit()
    if old:
        (_dir() / old).unlink(missing_ok=True)
    return _branding(db)


@router.delete("/admin/branding/{kind}", response_model=BrandingOut)
def reset_brand_image(kind: Kind, me: CurrentUser = Depends(admin),
                      db: Session = Depends(get_db)) -> BrandingOut:
    """Back to the built-in image."""
    row = db.get(BrandImage, kind)
    if row is not None:
        old = row.image_key
        db.delete(row)
        db.commit()
        (_dir() / old).unlink(missing_ok=True)
    return _branding(db)
