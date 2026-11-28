# CareCircle API

The Python backend for the CareCircle app and admin panel.
FastAPI + PostgreSQL. It follows `api-contract.md`: JSON with camelCase fields,
ISO 8601 UTC dates, and errors shaped as `{ "error": { "code", "message" } }`.

## What you need

- Python 3.12 or newer
- PostgreSQL 16, either with Docker (easiest) or installed normally

## Run it

All commands are run from the `backend/` folder.

**1. Start the database** (with Docker Desktop running):

```bash
docker compose up -d
```

This creates two databases: `carecircle` for the API and `carecircle_test` for the tests.
Without Docker, install PostgreSQL and create a user `carecircle` (password `carecircle`)
that owns both databases.

**2. Install the API** (once):

```bash
python -m venv .venv
# Windows:            .venv\Scripts\activate
# macOS / Linux:      source .venv/bin/activate
pip install -r requirements-dev.txt
```

Then copy `.env.example` to `.env` (Windows: `copy .env.example .env`), build the
tables, and load the demo data:

```bash
alembic upgrade head
python -m app.seed
```

**3. Start the API** (the one command):

```bash
uvicorn app.main:app --reload
```

Then open:

- http://localhost:8000/health shows `{"status":"ok","database":"ok"}`
- http://localhost:8000/docs is the interactive API docs page, which FastAPI writes from the code

If `/health` says `"database":"unavailable"` (HTTP 503), the database is not running
or `DATABASE_URL` in `.env` is wrong.

## Test it

```bash
pytest
```

261 tests run against a real PostgreSQL database built from the migrations, in about
20 seconds. They always use `TEST_DATABASE_URL` (default `carecircle_test`), never your
data. GitHub Actions runs them on every push (`.github/workflows/backend.yml`).

## Demo data and staff accounts

```bash
python -m app.seed      # two demo companies with patients, caregivers, supervisors; password demo1234
python -m app.cli create-org --name "Harbour Home Care"
python -m app.cli create-staff --role manager --email mia@example.com --name "Mia" --organization "Harbour Home Care"
python -m app.cli create-staff --role supervisor --email sue@example.com --name "Sue" --organization "Harbour Home Care"
python -m app.cli create-staff --role admin --email al@example.com --name "Al"   # the platform owner
python -m app.cli set-company --email ana@example.com --organization "Harbour Home Care"
python -m app.cli set-active --email someone@example.com --inactive
```

Staff accounts are never made by sign-up: with `app.cli`, or in the admin panel.

**Who runs what.**

| Role | Belongs to | May |
|---|---|---|
| Platform owner (`admin`) | No company; above them all | Create companies and each company's first manager (People → Add person, choosing the company); see every company |
| Manager | One company | Everything in that company, including creating supervisors and managers and changing supervisors' roles and permissions |
| Supervisor | One company | Run the care team: people, patients and caregivers, assigning caregivers, care plans |

A **family group** is a company made by a family member at sign-up (`organizations.kind =
"family"`), with the signer as its manager. Family names may repeat; company names may not.
Escalated missed-dose and care-task alerts go to a company's supervisors, or to its managers
when it has no supervisor (as in a family group). Both also appear on their bell in the admin
panel (`dose.missed`, `task.missed`; the task alert names no task, only the time).

**Roles and permissions.** People who sign up wait with role "pending" until a
supervisor gives them a role in the admin panel (People page). Supervisors can create,
edit and turn off people, assign patient and caregiver roles, give a person extra
permissions or take some of their role's away, and create roles with their own
permissions (Roles & permissions page). Supervisors manage patients' and caregivers'
permissions; only a manager (or the platform owner) manages a supervisor's. Roles are
shared by every company, so the Supervisor role itself is changed only by the platform
owner; a manager changes one supervisor at a time. Nobody can change their own role or
permissions, and the last supervisor or manager of a company cannot be removed. The seed creates one company, Harbour Home Care:
`sue@` (supervisor), `ana@`, `bob@` (patients), `sam@` (caregiver), `pat@` and `carl@`
(waiting for a role), `mia@` (manager of Harbour Home Care) and `al@` (platform owner). All are `@demo.carecircle.test`, password `demo1234`.

The seed then runs `python -m app.seed_care_records`, which adds a care team of eight on
rotation (`team.urmila.khadka@` and others, with signatures) and about five weeks of Bob
Fisher's doses given by them, care tasks and a shift note for every shift (one shift has no
note, one note was written late and one was corrected by Sue), so the export page has a full
month to show. Last, `python -m app.seed_more_demo` adds four more clients (Margaret
O'Neill, Joseph Walsh, Priya Sharma, Elsie Hart, with profile details), a full list of
realistic medicines for all six clients with about five weeks of doses, the new clients'
care plans and shift notes. On a database seeded before these were added, run
`python -m app.seed_care_records` and then `python -m app.seed_more_demo` once.

Demo data ages: after a few days the overview fills with missed doses and tasks. Run
`python -m app.seed_more_demo` again on any day to bring it up to today (it fills in the
last two days as if the team had kept working, leaving a few realistic misses).

## Background jobs

Run in a second terminal while the API is running:

```bash
python -m app.jobs                 # keeps running: reminders, alerts, pushes, cleanup
python -m app.jobs once alerts     # run one job now: reminders | alerts | due | cleanup
```

Missed-dose alerts go to linked caregivers who turned them on, 10 minutes after a dose
that was not confirmed, once each. For patients in a company, the company's supervisors are
also alerted if it is still unconfirmed 5 minutes later (straight away if no caregiver is linked).
Each company's supervisors can change both times in the admin panel (Company settings). Missed care tasks are emailed to the client's linked
caregivers at the task's deadline, and to supervisors if still not done 3 hours later. With no `SMTP_HOST`, emails are written to the log;
calls and pushes are logged for the demo.

## Admin panel

See `../admin/README.md`. In short: `cd ../admin && python -m http.server 5500`, then
open http://localhost:5500.

## Endpoints

The full list with request and response shapes is at http://localhost:8000/docs.

| Area | Endpoints |
|---|---|
| Sign-in | `POST /auth/sign-up`, `/auth/sign-in`, `/auth/refresh`, `/auth/sign-out`, `/auth/password-reset`, `/auth/password-reset/confirm`. Family sign-up: `POST /auth/sign-up` with `"accountType": "family"` and `"familyName"` (up to 80 characters, no `role`) creates a family group and makes the signer its **manager**, who runs it in the admin panel; they get an email saying so. |
| Notifications | `GET /notifications`, `POST /notifications/{id}/read`, `POST /notifications/read-all` (permission changes, for the person and their supervisors; missed doses, for the company's supervisors) |
| Incident alerts | Writing an incident record (`POST /entries`, kind `incident`) tells the company's supervisors and managers, or without a company the patient's other caregivers, by bell, phone and email: who, when and how serious, never what happened. |
| Email check | `GET /admin/email` (how email is set up, never the password) and `POST /admin/email/test` (sends a test to the platform owner and says what went wrong); platform owner only. |
| Live updates | `WS /notifications/live`: send `{"token": "<access token>"}` first; the server answers `{"type": "ready"}`, then `{"type": "changed", "topics": [...]}` the moment something is saved (`notification`, `doses`, `tasks`, `records`, `people`, `roles`, `company`; announced automatically for every saved row, see `app/services/live.py`; the access log and sign-ins are not announced), and `{"type": "ping"}` every 25 seconds. Who hears what: supervisors, managers and the platform owner get their company's news (the admin panel); a client's app gets only that client's own news, and a caregiver's app only that of the clients they are linked to (a new or ended link takes effect at once, without reconnecting); both also get `roles` and `company`. Close code 4401 = sign in again (refresh the token and reconnect), 4429 = too many open tabs. Built on PostgreSQL LISTEN/NOTIFY, so it also hears the jobs program; no extra service. Turn off with `LIVE_NOTIFICATIONS=false`. |
| Emails | Missed doses, care tasks not done, password resets, new accounts and caregiver invitations. Each has a designed HTML part and a plain-text part, made in `app/services/emails.py` (one layout for all; no health information, names escaped). Sent through SMTP (`SMTP_*` in `.env`, e.g. Gmail with an App Password); with no `SMTP_HOST` they are written to the log. `ADMIN_PANEL_URL` is where supervisors' email buttons point. |
| Me | `GET/PATCH /me`, `GET/PUT /me/preferences` (incl. alarm sound, vibration, snooze), `PUT/DELETE /me/push-token`, `GET /me/access-log` |
| Care links | `POST /care-links/invitations`, `GET /care-links`, `POST /care-links/invitations/{id}/accept`, `DELETE /care-links/{id}`. Only patients **without** a care company invite in the app (`/me` → `canInviteCaregivers`); for company patients these return 403 `linked_by_supervisor`, and the company's supervisors assign caregivers in the admin panel instead. |
| Medicines | `GET/POST /medicines`, `PATCH/DELETE /medicines/{id}` (care team only; patients view); admin: `GET/POST /admin/patients/{id}/medicines`, `PATCH/DELETE /admin/medicines/{id}`; `GET /reminders?day=` (patients; caregivers for linked patients), `POST /reminders/{id}/acknowledge`, `POST /reminders/{id}/skip` |
| Records | `GET/POST /health-records` (POST = upload a PDF or photo), `DELETE /health-records/{id}`, `GET /files/documents/{id}`, `GET/POST /entries`, `PUT /entries/{id}`, `POST /entries/photo`, `GET /files/photos/{id}` |
| Signatures | `GET/PUT /me/signature`: initials and a typed signature, set **once** by the person (409 `signature_locked` after that). Initials come from the first and last name and are unique in a company: when "SR" is taken, the next person gets a letter more from their last name ("SRI"); 409 `initials_taken` suggests one. `PUT /admin/users/{id}/signature` (`shiftnotes.correct`): a supervisor changes a caregiver's or patient's, a manager a supervisor's; never your own; the person is told. Old records keep the signature they were signed with. |
| Doses given | `POST /reminders/{id}/give` and `POST /reminders/{id}/refuse` (`{"reason"}`): a linked caregiver (or staff of the company) records that they gave the dose, or that the patient refused it (`medicines.give`, needs a signature). Saved as `given_by` / `skipped_by` on the reminder; the medicine record shows their initials. |
| Shift notes | `GET /patients/{id}/shift-notes/handover` (the company's shifts, the one now, the last note and the notes for this shift: show it when a shift starts), `GET /patients/{id}/shift-notes?from=&to=`, `POST /patients/{id}/shift-notes` (`shiftStart`, optional `day`, `text`, optional `mood`: settled, restless, upset or asleep; `shiftnotes.write`; signed, and the server saves the time it was written). A note may be written from the start of its shift until 7 days later; more than 2 hours after the shift ended it is marked late. Admin: `GET /admin/patients/{id}/shift-notes?month=YYYY-MM` (notes and the shifts with no note), `PATCH /admin/shift-notes/{id}` (`text`, `reason`; `shiftnotes.correct`; the caregiver's own words are kept and they are told). The company's shifts are `shifts` on `PATCH /admin/organizations/{id}` (default 7-15, 15-23, 23-7; up to 6). |
| Exports | `GET /admin/patients/{id}/exports/{medication|tasks|shift-notes}?period=YYYY-MM|YYYY&format=pdf|csv` (`records.export`; written to the access log). Medicines for a month is the medication administration record (one square per dose with the initials of who gave it, M missed, R refused, S skipped, P taken by the patient in the app, and a signature list); for a year, adherence by month and by medicine. Care tasks: on time, late and not done, by task and by caregiver. Shift notes: date and shift, the note, the signature, with missing shifts and corrections. PDFs are made with reportlab (`app/services/exports.py`). |
| Care tasks | `GET /tasks`, `POST/DELETE /tasks/{id}/complete`, `POST /tasks/extra`, `GET/POST /tasks/plan`, `PATCH /tasks/plan/{id}` (with `tasks.plan`; only supervisors remove tasks); admin: `GET/POST /admin/patients/{id}/tasks`, `PATCH/DELETE /admin/tasks/{id}`, `GET /admin/today`, `POST/DELETE /admin/tasks/{id}/complete` |
| People and roles | `GET /admin/me`, `GET/POST /admin/users`, `GET/PATCH/DELETE /admin/users/{id}` (profile; delete = turn off), `PATCH /admin/users/{id}` (details, and `email`: both the old and the new address are told; a supervisor's or manager's email only by a manager), `PUT /admin/users/{id}/role`, `PUT /admin/users/{id}/permissions`, `POST/DELETE /admin/users/{id}/photo`, `GET /admin/permissions`, `GET/POST /admin/roles`, `PATCH/DELETE /admin/roles/{id}` |
| Admin panel | `GET /admin/overview`, `/admin/users`, `PATCH /admin/users/{id}` (active, company), `/admin/patients/{id}` (+ `/reminders`, `/documents`, `/entries`, `.csv` exports), `/admin/caregivers/{id}`, `POST /admin/patients/{id}/caregivers` (`caregiverId`, or several with `caregiverIds`), `POST /admin/caregivers/{id}/patients` (`patientIds`: one caregiver to several patients; all or nothing, already-assigned ones left as they are, one combined message per person) and `DELETE /admin/patients/{id}/caregivers/{caregiverId}` (assign and remove a caregiver at once, same company only, permission `links.manage`; both people are notified; an open invitation becomes the assignment), `GET/POST /admin/organizations`, `PATCH /admin/organizations/{id}` (missed-dose alert times), `POST/DELETE /admin/organizations/{id}/logo`, `POST/DELETE /admin/branding/{logo|mark}` (platform owner), `/admin/access-log`. Managers and supervisors see their own company only; the platform owner sees all. |

Where the API adds to or differs from `api-contract.md`: **`docs/CONTRACT-NOTES.md`**
(please share with Biplav).

## More documents

- `docs/DESIGN.md`: design, tables, access rules, security and testing (for the report)
- `docs/DEPLOY.md`: the demo-day checklist and how to host it
- `docs/CONTRACT-NOTES.md`: notes for the app developer

## Settings

Every setting comes from environment variables or `.env`; `.env.example` lists and
explains all of them. A blank value means "use the default". The important ones:

| Variable | Example | What it does |
|---|---|---|
| `ENVIRONMENT` | `development` | `production` hides `/docs`, forces HTTPS, refuses `CORS_ORIGINS=*` and the placeholder secret |
| `DATABASE_URL` | `postgresql+psycopg://user:pass@localhost:5432/carecircle` | The API's database (`postgres://` from a host is fine) |
| `TEST_DATABASE_URL` | `...5432/carecircle_test` | Database used by `pytest` only |
| `JWT_SECRET` | 48+ random characters | Signs access tokens. Different in every environment. |
| `CORS_ORIGINS` | `http://localhost:5500` | Browser origins allowed to call the API (the admin panel) |
| `TRUST_PROXY_HEADERS` | `true` when hosted | Read the client IP and HTTPS from the host's proxy |
| `PHOTO_DIR` | `storage/photos` | Private folder for photos |
| `STORAGE_DIR` | `storage/files` | Private folder for uploaded documents (`STORAGE_BACKEND=local`) |
| `SMTP_HOST` … | | Real email; empty = log only |
| `PUSH_PROVIDER` | `log` or `expo` | Real phone pushes through Expo |

## Folder structure

```
backend/
  app/
    main.py             Builds the app: middleware, error handlers, routes
    core/               config, errors, security (passwords, tokens), rate limits, HTTPS
    db/models.py        Every table (keep in step with migrations/)
    db/session.py       Database engine and the get_db dependency
    schemas/            Request and response shapes (camelCase JSON)
    api/deps.py         "Who is asking?" and role guards, used by every endpoint
    api/routes/         auth, me, care_links, medicines, health_records, entries, admin
    services/access.py  "May this person see this patient?": the one place for that rule
    services/           reminders, photos, stats, mailer, sessions
    jobs/               background jobs and how notifications are sent
    cli.py              create staff accounts, turn accounts on/off
    seed.py             demo data
  migrations/           Alembic migrations (the real schema)
  tests/                pytest
  docs/                 design, deployment, notes for the app developer
  docker-compose.yml    Local PostgreSQL
```

## Conventions for new endpoints

- Request and response bodies extend `CamelModel`. Unknown fields are rejected with 422,
  so nobody can sneak in fields like `"role": "admin"`.
- Start from a guard in `api/deps.py` (`patient_only`, `current_user`, …) and check patient
  access with `services/access.py`. Use 404, not 403, when the data belongs to someone else.
- To fail, `raise ApiError(404)` (or 401, 403, 422 with `fields=`).
- Error messages, logs and notifications never include health information or submitted values.

## Database tables

The schema lives in Alembic migrations (`migrations/versions/`), so a new database can be
built from nothing:

```bash
alembic upgrade head                              # build or update the database
alembic revision --autogenerate -m "what changed" # after editing app/db/models.py
alembic downgrade -1                              # undo the last migration
```

`pytest` builds its own database from these migrations on every run and fails if
`app/db/models.py` and the migrations disagree.

```mermaid
erDiagram
    users ||--o{ auth_sessions : "signs in"
    users ||--o{ password_reset_tokens : "resets"
    users ||--o| user_preferences : has
    users ||--o{ push_tokens : has
    users ||--o{ care_links : "patient invites"
    users ||--o{ care_links : "caregiver accepts"
    users ||--o{ medicines : takes
    medicines ||--o{ reminders : "job creates"
    reminders ||--o{ alerts_sent : "missed-dose alerts"
    users ||--o{ health_documents : owns
    users ||--o{ record_entries : "about patient"
    record_entries ||--o{ record_entry_history : "earlier versions"
    record_entries ||--o| entry_photos : "photo"
    users ||--o{ access_log : "viewer / patient"

    users { uuid id PK
            string email UK "lowercase"
            string role "patient | caregiver | supervisor | manager | admin"
            string password_hash "argon2"
            bool is_active
            string timezone "IANA, e.g. America/St_Johns" }
    care_links { uuid id PK
                 uuid patient_id FK
                 uuid caregiver_id FK "null until accepted"
                 string invited_email
                 string status "pending | active | ended" }
    medicines { uuid id PK
                uuid patient_id FK
                string name
                string_array times "HH:MM local"
                date start_date
                date end_date "nullable" }
    reminders { uuid id PK
                uuid medicine_id FK
                timestamptz scheduled_at "UTC"
                timestamptz acknowledged_at "set only by the patient" }
    record_entries { uuid id PK
                     uuid patient_id FK
                     string kind "medical | behavioural | incident | medication"
                     timestamptz recorded_at "server sets"
                     uuid recorded_by FK "server sets"
                     int version }
    access_log { bigint id PK
                 uuid viewer_id FK
                 uuid patient_id FK
                 string action
                 timestamptz at "append-only" }
```

Rules the database enforces on its own:

- `role` can only be one of the four roles; emails are unique and stored in lowercase.
- Only one open (pending or active) link between a patient and an email address.
- `severity` only on incidents, `mood` only on behavioural records, `medicineName` only on
  medication records. Text limits match the contract (100 and 2000 characters).
- A reminder exists once per medicine and time; an alert is sent once per reminder,
  person and channel.
- `access_log` rows can be added but never changed or deleted (a trigger refuses).
