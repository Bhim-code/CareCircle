"""CareCircle's logo comes from the backend, so it can change without a new app release."""

import io
from urllib.parse import urlsplit

from PIL import Image

from tests.helpers import sign_up, staff


def _png(size=(2400, 600), color=(40, 90, 160)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, color).save(out, format="PNG")
    return out.getvalue()


def _get(client, uri):
    parts = urlsplit(uri)
    return client.get(parts.path + "?" + parts.query)


def test_built_in_logo_without_signing_in(client):
    body = client.get("/branding").json()
    assert body["appName"] == "CareCircle"
    for kind in ("logo", "mark"):
        assert body[kind]["custom"] is False and body[kind]["uri"].endswith(f"/files/branding/{kind}?v=default")
        image = _get(client, body[kind]["uri"])
        assert image.status_code == 200 and image.headers["content-type"] == "image/png"
        assert image.content.startswith(b"\x89PNG")


def test_admin_changes_and_resets_the_logo(client):
    admin = staff(client, "admin")
    body = client.post("/admin/branding/logo", headers=admin.auth,
                       files={"file": ("new.png", _png(), "image/png")})
    assert body.status_code == 200, body.text
    logo = body.json()["logo"]
    assert logo["custom"] is True and "v=default" not in logo["uri"] and logo["updatedAt"]
    assert body.json()["mark"]["custom"] is False  # the other one is untouched
    # Everyone, signed in or not, now gets the new one.
    assert client.get("/branding").json()["logo"]["uri"] == logo["uri"]
    image = _get(client, logo["uri"])
    with Image.open(io.BytesIO(image.content)) as im:
        assert im.size == (1600, 400)  # made smaller
    assert image.headers["cache-control"] == "public, max-age=86400"
    # An old link still works but is only kept for a few minutes.
    assert "max-age=300" in client.get("/files/branding/logo?v=default").headers["cache-control"]
    reset = client.delete("/admin/branding/logo", headers=admin.auth).json()
    assert reset["logo"]["custom"] is False and reset["logo"]["uri"].endswith("v=default")


def test_replacing_keeps_one_file(client):
    admin = staff(client, "admin")
    first = client.post("/admin/branding/mark", headers=admin.auth,
                        files={"file": ("a.png", _png((800, 800)), "image/png")}).json()["mark"]["uri"]
    second = client.post("/admin/branding/mark", headers=admin.auth,
                         files={"file": ("b.png", _png((800, 800), (200, 0, 0)), "image/png")}).json()["mark"]["uri"]
    assert first != second
    with Image.open(io.BytesIO(_get(client, first).content)) as im:  # the old link now shows the new image
        assert im.getpixel((10, 10))[:3] == (200, 0, 0)


def test_only_admins_and_only_images(client):
    sue = staff(client, "supervisor", "Sue")
    ana = sign_up(client, "Ana", "patient")
    for person, status in ((sue, 403), (ana, 403)):
        assert client.post("/admin/branding/logo", headers=person.auth,
                           files={"file": ("a.png", _png(), "image/png")}).status_code == status
        assert client.delete("/admin/branding/logo", headers=person.auth).status_code == status
    assert client.post("/admin/branding/logo", files={"file": ("a.png", _png(), "image/png")}).status_code == 401
    admin = staff(client, "admin")
    assert client.post("/admin/branding/logo", headers=admin.auth,
                       files={"file": ("a.svg", b"<svg/>", "image/svg+xml")}).status_code == 415
    assert client.post("/admin/branding/banner", headers=admin.auth,
                       files={"file": ("a.png", _png(), "image/png")}).status_code == 422
    assert client.get("/files/branding/banner").status_code == 404
