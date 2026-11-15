# CareCircle logo

Two linked rings (the patient and the people who care for them) and the name, in the
panel's greens (`#2E6A5C`, `#7FB5A6`) and ink (`#1C2433`). The name is drawn as shapes from
Atkinson Hyperlegible Bold (the admin panel's font, SIL Open Font License), so the SVG files
look the same on every computer.

| File | Use |
|---|---|
| `carecircle-logo.svg` / `.png` | Rings and name, on light backgrounds (documents, slides, website) |
| `carecircle-logo-white.svg`, `carecircle-logo-on-dark.png` | On dark or green backgrounds |
| `carecircle-mark.svg` / `.png` | The rings alone (small spaces) |

The mobile app's icons (`assets/icon.png`, `assets/android-icon-*.png`, `assets/splash-icon.png`)
and its loading-screen logo (`assets/images/carecircle-logo.png`) use the same rings.

The admin panel and the app can also load the logo from the server (`GET /branding`), and an
admin can replace it in the admin panel (CareCircle logo page) without a new app release.

Rules: keep space around the logo at least as wide as one ring; do not stretch, recolour or
add effects; use the white version on dark or green backgrounds.
