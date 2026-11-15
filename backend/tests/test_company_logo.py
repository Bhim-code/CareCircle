"""Each company can upload a logo; members see it in the admin panel and the app."""

import io
from urllib.parse import urlsplit

import pytest
from PIL import Image

from tests.helpers import join_company, sign_up, staff


def _image(fmt="PNG", size=(800, 400), color=(15, 118, 110)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, color).save(out, format=fmt)
    return out.getvalue()


@pytest.fixture
def team(client):
    sue = staff(client, "supervisor", "Sue")
    rita = staff(client, "supervisor", "Rita", organization="Other Care")
    ana = sign_up(client, "Ana", "patient")
    join_company(ana)
    return sue, rita, ana


def _company(client, person) -> dict:
    [company] = client.get("/admin/organizations", headers=person.auth).json()
    return company


def _upload(client, person, company_id, data, name="logo.png", kind="image/png"):
    return client.post(f"/admin/organizations/{company_id}/logo", headers=person.auth,
                       files={"file": (name, data, kind)})


def _fetch(client, uri):
    parts = urlsplit(uri)
    return client.get(parts.path + "?" + parts.query)


def test_supervisor_uploads_logo_and_members_see_it(client, team):
    sue, rita, ana = team
    company = _company(client, sue)
    assert company["logoUri"] is None
    response = _upload(client, sue, company["id"], _image("JPEG"), "logo.jpg", "image/jpeg")
    assert response.status_code == 200, response.text
    uri = response.json()["logoUri"]
    assert "/files/logos/" in uri
    served = _fetch(client, uri)
    assert served.status_code == 200 and served.headers["content-type"] == "image/png"
    with Image.open(io.BytesIO(served.content)) as image:
        assert image.format == "PNG" and max(image.size) == 512  # made smaller
    # The panel's who-am-I and the app's /me both carry the company with its logo.
    staff_me = client.get("/admin/me", headers=sue.auth).json()["company"]
    assert staff_me["name"] == company["name"] and staff_me["logoUri"]
    app_me = client.get("/me", headers=ana.auth).json()["company"]
    assert app_me["id"] == company["id"] and _fetch(client, app_me["logoUri"]).status_code == 200


def test_replace_and_remove(client, team):
    sue = team[0]
    company = _company(client, sue)
    first = _upload(client, sue, company["id"], _image()).json()["logoUri"]
    second = _upload(client, sue, company["id"], _image(color=(200, 0, 0))).json()["logoUri"]
    assert first != second
    assert _fetch(client, first).status_code == 404  # the old file is gone
    assert client.delete(f"/admin/organizations/{company['id']}/logo", headers=sue.auth).json()["logoUri"] is None
    assert _fetch(client, second).status_code == 404
    assert client.get("/admin/me", headers=sue.auth).json()["company"]["logoUri"] is None


def test_only_images_up_to_2_mb(client, team):
    sue = team[0]
    company_id = _company(client, sue)["id"]
    assert _upload(client, sue, company_id, b"<svg xmlns='http://www.w3.org/2000/svg'/>", "a.svg",
                   "image/svg+xml").status_code == 415
    assert _upload(client, sue, company_id, b"%PDF-1.4 not a logo", "a.png").status_code == 415
    assert _upload(client, sue, company_id, b"\x89PNG\r\n\x1a\nbroken").status_code == 415
    assert _upload(client, sue, company_id, b"\x89PNG\r\n\x1a\n" + b"0" * (2 * 1024 * 1024)).status_code == 413


def test_only_own_company_and_staff_with_the_permission(client, team):
    sue, rita, ana = team
    other = _company(client, rita)
    assert _upload(client, sue, other["id"], _image()).status_code == 404
    assert _upload(client, ana, other["id"], _image()).status_code == 403
    assert client.delete(f"/admin/organizations/{other['id']}/logo", headers=sue.auth).status_code == 404
    admin = staff(client, "admin")
    assert _upload(client, admin, other["id"], _image()).status_code == 200


def test_links_are_signed_and_expire(client, team):
    sue = team[0]
    company = _company(client, sue)
    uri = _upload(client, sue, company["id"], _image()).json()["logoUri"]
    assert _fetch(client, uri.replace("sig=", "sig=0")).status_code == 404
    assert _fetch(client, uri.split("&sig=")[0]).status_code == 422
    parts = urlsplit(uri)
    expired = parts.path + "?" + "&".join(
        "expires=1" if p.startswith("expires=") else p for p in parts.query.split("&"))
    assert client.get(expired).status_code == 404


def test_no_company_means_no_brand(client):
    bob = sign_up(client, "Bob", "patient")
    assert client.get("/me", headers=bob.auth).json()["company"] is None
