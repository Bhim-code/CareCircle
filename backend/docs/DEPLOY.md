# Demo day and deployment

> **Quickest route:** `deploy/AZURE.md` runs everything (database, API, jobs, admin panel and
> HTTPS) on one Azure Linux machine with Docker, step by step. The rest of this page covers
> other hosts.

## Demo-day checklist (on a laptop, about 5 minutes)

Do this the day before as well, so any surprise shows up early.

1. Start Docker Desktop, then in `backend/`:
   ```bash
   docker compose up -d
   .venv\Scripts\activate             # macOS/Linux: source .venv/bin/activate
   alembic downgrade base && alembic upgrade head
   python -m app.seed
   ```
2. Terminal 1, the API: `uvicorn app.main:app --host 0.0.0.0 --port 8000`
   (`--host 0.0.0.0` lets a phone on the same Wi-Fi reach it at `http://<laptop-ip>:8000`).
3. Terminal 2, the jobs: `python -m app.jobs`
4. Terminal 3, the admin panel: `cd ../admin && python -m http.server 5500`
5. Check:
   - http://localhost:8000/health shows `"ok"`
   - http://localhost:5500 lets you sign in as `sue@demo.carecircle.test` / `demo1234`
   - `pytest` passes (optional, about 20 seconds)

Things to show:

- In the panel, the overview's adherence circle, then Ana's records, her reminders and a
  CSV export. Then the access log, which now lists everything you just looked at.
- Sign in as `ana@demo.carecircle.test` on the panel: refused (patients use the app).
- A missed-dose alert: in the app (or at `/docs`), sign in as Ana and do not confirm a
  dose. Or run `python -m app.jobs once alerts` after a dose is 60 minutes overdue. The
  alert email to Sam appears in the API's log.
- Security: in `/docs`, sign in as Bob and ask for Ana's records with `?patientId=`. You
  get 404.

## Hosting it for a demo (optional)

Any host that runs Python and PostgreSQL works (Render, Railway, Fly.io, a university
VM). Free tiers change often, so check the host's current plans. The pieces:

| Piece | Command | Notes |
|---|---|---|
| PostgreSQL 16 | (managed database) | Copy its connection URL into `DATABASE_URL`. A `postgres://` URL is fine. |
| API (web service) | build: `pip install -r requirements.txt`<br>start: `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT --proxy-headers` | Root directory `backend` |
| Jobs (background worker) | `python -m app.jobs` | Same environment variables as the API. If the host has no workers, a cron running `python -m app.jobs once alerts` every 5 minutes also works. |
| Admin panel (static site) | no build; publish the `admin/` folder | Set `config.js` to the API's HTTPS address and add it to the CSP in `index.html` |

Environment variables for the API and jobs:

```
ENVIRONMENT=production
DATABASE_URL=<from the database>
JWT_SECRET=<python -c "import secrets; print(secrets.token_urlsafe(48))">
CORS_ORIGINS=https://<your-admin-panel-address>
TRUST_PROXY_HEADERS=true          # the host's proxy terminates HTTPS
PUBLIC_BASE_URL=https://<your-api-address>
ADMIN_PANEL_URL=https://<your-admin-panel-address>   # email buttons and password links point here
PASSWORD_RESET_URL=               # empty: links open the admin panel's page (works on any device)
SMTP_HOST=… SMTP_PORT=587 SMTP_USERNAME=… SMTP_PASSWORD=… SMTP_FROM=…   # otherwise emails are only logged
PUSH_PROVIDER=expo                # optional; otherwise pushes are logged
PHOTO_DIR=/data/photos            # on a persistent disk (see below)
STORAGE_DIR=/data/files
```

**Never leave `ADMIN_PANEL_URL` out:** it defaults to `http://localhost:5500`, so every
email button and password link would point at the sender's own computer.

For real use, send email through a transactional email service on your own domain
(for example Amazon SES, Postmark or Brevo, all with SMTP). Gmail with an App Password is
fine for testing, but it limits how many emails a day it sends and alerts can land in spam.

In production the API refuses plain HTTP, hides `/docs`, refuses `CORS_ORIGINS=*`, and
refuses the placeholder `JWT_SECRET`.

After the first deploy, create the staff accounts from the host's shell:

```bash
python -m app.cli create-staff --role admin --email you@example.com --name "Your Name"
```

Don't run `python -m app.seed` on a hosted database that real people will use (it refuses
when `ENVIRONMENT=production`).

**Photos and documents:** photos are saved in `PHOTO_DIR` and uploaded documents in
`STORAGE_DIR`, both on the server's disk. Many hosts wipe the disk on every deploy, so attach
a persistent disk (volume), point both at it (as above), and include it in your backups.
Losing `STORAGE_DIR` loses people's documents.

**Backups:** turn on the managed database's daily backups (with point-in-time recovery if
the host offers it), back up the persistent disk, and try restoring a backup once before
real clients use the system.

**Health information:** care records are personal health information. Check the privacy
law where your clients live (for example PHIA in Newfoundland and Labrador, and PIPEDA in
Canada): where the data may be stored, consent, and what to do after a breach.

**A demo server:** to show the system with demo data on a host that is not used by real
people, set `ENVIRONMENT=development` and run `python -m app.seed` once. Before each demo,
run `python -m app.seed_more_demo` to bring the demo up to today.
