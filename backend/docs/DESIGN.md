# CareCircle backend: design, data, access rules and testing

CareCircle reminds patients to take their medicines and alerts the people who care for
them when a dose is missed. This document describes the server side: the API, the
database, the admin panel and the background jobs.

## 1. Architecture

```
 Phone app (Expo / React Native)  ──┐
                                    ├── HTTPS + JSON ──►  FastAPI (Python)  ──►  PostgreSQL
 Admin panel (HTML + Tailwind + JS) ┘                         │
                                                              └── Background jobs (Python)
                                                                   email · phone · push
```

- **API** (`app/`): FastAPI. Every endpoint declares its request and response shapes with
  Pydantic, which gives input validation and the generated docs page at `/docs`.
- **Database**: PostgreSQL 16, accessed with SQLAlchemy 2. The schema is versioned
  with Alembic migrations, and the test suite builds its database from them.
- **Jobs** (`app/jobs/`): a separate process that creates reminder rows, sends
  missed-dose alerts to caregivers (and, for patients in a company, to its supervisors if
  the dose is still unconfirmed some minutes later; each company sets both times), and sends "medicine due" pushes to patients.
- **Admin panel** (`../admin/`): a static web page for supervisors and admins that uses the
  same API.

Code is layered: `api/routes` (HTTP) → `services` (rules: access, reminders, photos,
statistics) → `db/models` (tables). The access rules live in one module,
`services/access.py`, plus one sign-in check in `api/deps.py`, so they can be reviewed
and tested in one place.

## 2. Data

The ER diagram is in `backend/README.md`. Main tables:

| Table | Holds |
|---|---|
| `organizations` | Care companies |
| `users` | Everyone: their role (`role_id`) and its kind (`patient`, `caregiver`, `supervisor`, `admin`, or `pending` while waiting for a role), company, argon2 password hash, time zone, active flag. A supervisor must have a company; an admin never has one; pending means no role (database rules). |
| `roles`, `permissions` | Named roles (four built in, more can be created) and the fixed permission list |
| `role_permissions` | Many-to-many: which permissions each role has (editable in the panel) |
| `user_permissions` | Many-to-many: extra permissions given to one person, with who gave them |
| `user_permission_revocations` | Role permissions taken away from one person, with who took them away |
| `user_profiles` | Profile details: phone, date of birth, address, emergency contact, notes, photo |
| `account_changes` | Every change to an account (role, permissions, on/off, details, photo), with before and after. Append-only. |
| `auth_sessions` | One row per refresh token (stored as a SHA-256 hash), grouped by sign-in |
| `care_links` | Patient → caregiver invitations and links (`pending`, `active`, `ended`) |
| `medicines`, `reminders` | What to take and when (local times), and each dose as an exact UTC moment with when it was confirmed |
| `alerts_sent` | One row per missed-dose alert; its unique key makes "send once" a database rule |
| `health_documents` | A patient's documents: title, category, date, and (since migration 0005) the uploaded file's private storage key, type, size, display name, who uploaded it, and when it was deleted (hidden; the file is kept) |
| `care_tasks` | The care plan: tasks per client (title, instructions, local time or "any time", weekdays, dates, grace minutes). A schedule change ends the task and starts a new version, so past days keep their plan. |
| `task_completions` | What happened each day: done or skipped (with reason), by whom and when; once per task per day (database rule). Rows without a task are extra work. |
| `task_alerts` | Missed-task alerts, once per task, day, person and stage (caregiver, then supervisor) |
| `record_entries`, `record_entry_history` | Written records and a full copy of every earlier version |
| `entry_photos` | Private photos attached to records |
| `user_preferences`, `push_tokens` | Settings and phone tokens |
| `notifications` | Messages for one person (e.g. "Your permissions changed"), with who caused them, whom they are about, and when they were read |
| `access_log` | Who viewed which patient's data, when, and whether it was allowed. Append-only. |

Design decisions:

- **Time.** Medicines store local clock times and the patient's IANA time zone.
  Reminders store exact UTC moments, so daylight-saving changes keep "08:00" at 08:00.
  A reminder is never created for a moment before its medicine was added, which avoids
  false "missed" alerts.
- **Never confirm on the patient's behalf.** Only the patient's "I took it" sets
  `acknowledged_at`.
- **Defence in depth.** Key rules are also database constraints: allowed roles, one open
  link per patient and email, kind-specific fields, text limits, unique reminders and
  alerts, and the append-only access log (a trigger refuses UPDATE and DELETE).

## 3. Who may do what

**Roles and permissions are data.** Every new account starts as `pending` and can do
nothing until a supervisor gives it a role. A role has a *kind* (how the app treats the
person: patients get reminders, caregivers are linked to patients, supervisors use the
admin panel) and a set of *permissions* (what they may do). The permission list is fixed
in `app/core/permissions.py`, because each one is checked by an endpoint. Which role has
which permission, new roles (e.g. "Night nurse"), and permissions given to or taken away
from one person are all managed in the admin panel. A person's permissions are
(their role's + the extra ones given to them) - the ones taken away from them
(`user_permission_revocations`, cleared when their role changes). Supervisors change the
permissions of patients and caregivers (and caregiver and patient roles); only an admin
changes a supervisor's or a supervisor role's; admins always have every permission.

Guardrails: nobody can change their own role or permissions (including by editing their
own role); the last active supervisor cannot be demoted or turned off; only an admin can
give the admin role; and every change is written to the append-only `account_changes`
table with before and after, so it can be reviewed and reversed.

The table shows the **default** permissions of the built-in roles:

| | Patient | Caregiver | Supervisor | Admin |
|---|---|---|---|---|
| Sign up in the app | yes, then waits for a role | yes, then waits for a role | no, given by a supervisor or created on the server | no, created on the server |
| Own reminders, confirm a dose, medicines, documents | yes | no | — | — |
| Read written records | own | linked patients only (active link) | own company's patients, read only, logged | all companies, read only, logged |
| See patients and caregivers in the panel | — | — | all of their own company, nothing else | everyone |
| Write medical / behavioural / incident / medication | yes / no / yes / yes | no / yes / yes / yes | no | no |
| Edit a record | only their own | only their own | no | no |
| Invite or remove caregivers | yes | accept, decline or leave | — | — |
| Admin panel | no | no | own company: see everyone and their records; create, edit, turn off people; assign roles and permissions; create roles | everything, every company; create companies and move people |
| See who viewed their data | yes | — | the full access log | the full access log |

How this is enforced:

1. **Who is asking.** `current_user` (`api/deps.py`) checks the token signature and
   expiry, that the account is still active, and that the sign-in has not been ended. So
   signing out or deactivating an account takes effect on the very next request.
2. **Role and permission.** Route guards (`patient_only`, `staff`) check the kind; every
   admin endpoint also needs a named permission (`need("records.export")` and so on in
   `api/routes/admin.py`), and writing a record needs `entries.write.<kind>`. Both return
   **403**.
3. **Which company.** Every admin endpoint limits a supervisor's queries to their own
   company (`_company` / `_scope` in `api/routes/admin.py`). Opening another company's
   patient or caregiver by id returns 404 and is logged as refused.
4. **Which patient.** `services/access.py` answers "may this person read this patient?".
   Caregivers need an *active* link. Someone else's data returns **404**, never 403, so the
   API does not reveal that a record exists.
5. **Input.** Every body rejects unknown fields, so `recordedBy`, `role` or `isActive`
   cannot be smuggled in. `recordedAt` and `recordedBy` always come from the token.
6. **Logging.** Caregiver reads and every supervisor or admin view and export are
   written to `access_log`, as are refused attempts to use the admin API.

## 4. Security measures

- Passwords: argon2id. A wrong password, an unknown email and a deactivated account
  get the same 401 and take the same time.
- Tokens: 15-minute JWT access tokens. Refresh tokens are random, stored only as hashes,
  single-use, and reuse of an old one ends the whole sign-in (theft detection).
- Password reset never reveals whether an email exists. Links are single-use, expire in 30
  minutes, and a reset signs the person out everywhere.
- Rate limits on sign-in (per IP and per account), sign-up, refresh and password reset.
- HTTPS only in production (plain HTTP refused, HSTS), security headers, `no-store`
  caching on API responses, CORS limited to the admin panel's address.
- Photos: type checked from the file's bytes (JPEG or PNG only), at most 5 MB, stored under
  random names outside any web folder, and served only through HMAC-signed links that
  expire in 15 minutes. Links are handed out only to people allowed to read the record.
- No health information in logs, error messages or notifications. Errors never echo
  submitted values. Alerts say "a scheduled dose", never the medicine.
- Uploaded documents: type checked from the bytes (PDF, JPEG, PNG, HEIC), at most 10 MB;
  photos are decoded and re-saved, which proves they are images, turns HEIC into JPEG and
  strips hidden metadata such as GPS location; PDFs with scripts, launch actions or
  embedded files are refused; display names are cleaned. Files live in private storage
  behind one interface (`services/storage.py`) under random names, and are opened only
  through signed links that expire, served with a `sandbox` Content-Security-Policy.
- CSV exports are protected against spreadsheet formula injection.
- Admin panel: data is inserted as text only (no HTML), with a strict
  Content-Security-Policy and no third-party scripts, fonts or styles.

## 5. Testing

`pytest` runs 261 automated tests against a real PostgreSQL database built from the
migrations (about 20 seconds). Each test starts with empty tables.

| File | What it proves |
|---|---|
| `test_auth.py` (22) | Sign-up cannot create staff; same error for bad password or unknown email; forged tokens refused; refresh rotation and theft detection; sign-out and deactivation work at once; password reset; rate limits; HTTPS enforcement |
| `test_entries.py` (28) | Two patients and two caregivers: nobody reads or edits anyone else's records (404 by id, too); role/kind table; server-set fields; history kept; ending a link removes access; photo type, size, ownership, expiry and forged links |
| `test_medicines_care_team.py` (8) | Supervisors add, change the dosage of and stop medicines in their own company only; patients cannot (403); caregivers only for linked patients, `patientId` with two; dosage on reminders; logged; supervisors can take the permission away |
| `test_medicines_reminders.py` (15) | Own reminders only; the patient's local day; daylight saving; idempotent generation; "I took it" only by the owner and never by the server |
| `test_admin.py` (9) | Patients and caregivers refused (and logged); supervisor cannot change patients or settings; every view and export logged; CSV injection safe; patients see who viewed them |
| `test_care_tasks.py` (22) | Status rules over a day (upcoming, due, done, late, skipped, missed) in the client's time zone; tasks added after their time start the next day; weekdays, dates, removal; rescheduling keeps history; done once, undo by the same person, skip needs a reason, no future days; strangers and other companies refused; extra work; permissions; the Today table; caregiver-then-supervisor alerts once, with no task name in the email; caregivers plan only with the tasks.plan permission, only for linked clients, edit only tasks they added, and never remove tasks (supervisors only) |
| `test_documents.py` (24) | Patient and linked caregiver upload real PDFs, JPEG, PNG and iPhone HEIC (converted to JPEG); GPS and camera data removed; fake, broken, oversized, scripted and attachment-carrying files refused; strangers cannot upload, list or open (404, forged and expired links fail); ending a link ends access; permissions switch uploading and viewing off; delete rules; storage cannot escape its folder; a missing file gets a plain "Choose a file to upload." |
| `test_notifications.py` (7) | A permission given by an admin reaches the caregiver (stored and pushed) and both supervisors of their company, not other companies or the admin; one taken away by a supervisor is not sent back to them; no change, no message; an admin changing a supervisor tells the others; a role change tells each person it changes (not those it does not) and gives each company's supervisors one summary; read one and all, only your own; patients are told too |
| `test_permission_revoke.py` (10) | A supervisor takes a role permission away from one caregiver (enforced at once, others keep it) and gives it back; leaving `revoked` out keeps it; only role permissions can be taken away; only an admin changes a supervisor's (who keeps the web sign-in); nobody changes their own or an admin's; a new role starts clean; only admins change supervisor roles; history; the catalogue says which app |
| `test_people_roles.py` (17) | New sign-ups wait with no access; assigning a role unlocks the app and signs them out; supervisors can make supervisors; nobody changes their own role or permissions; last supervisor protected; only admins give admin; patient-to-caregiver ends links but keeps records; extra permissions and role permissions take effect at once; custom roles; a limited supervisor role is enforced; create person with set-password email; profile, photo and history (append-only); delete keeps records; other companies out of reach |
| `test_companies.py` (16) | Two companies: each supervisor sees all of their own company's patients and caregivers and none of the other's (lists, search, by id, CSV, overview, access log); a supervisor can switch only their own company's caregivers on or off (signs them out at once); only admins create companies and move people |
| `test_skip_doses.py` (14) | Skip only by the patient, once, not when taken, not hours early; take after skip; skipped doses get no missed-dose alert or due push; never both taken and skipped (database rule); staff see skipped separately; caregivers read linked patients' doses only, logged, and cannot confirm or skip |
| `test_branding.py` (4) | `GET /branding` works without signing in and gives the built-in logo and mark; an admin replaces and resets each (PNG/JPEG, made smaller, one file kept); new links are cached for a day, old ones for 5 minutes; supervisors and patients get 403, SVG 415 |
| `test_company_logo.py` (6) | Supervisors upload, replace and remove their own company's logo (JPEG/PNG, 2 MB; SVG, PDF and broken images refused); saved as a PNG of at most 512 px; members get it in `/admin/me` and `/me`; signed links expire, old files are deleted; other companies 404, patients 403 |
| `test_company_settings.py` (8) | A new company starts at 10 and 5 minutes; supervisors change their own company's times only (404 for others, 403 without `company.settings`), checked 1–240 and 0–240; alerts and the dose status follow the company's times; patients without a company use the default |
| `test_jobs.py` (15) | Missed-dose alert after 10 minutes, sent once, only to linked caregivers who opted in, retried on failure; company patients: supervisors 5 minutes later (at once with no caregiver), never other companies or turned-off supervisors, not after confirm or skip; due pushes once; no medicine names |
| `test_care_links.py` (8), `test_preferences.py` (5) | Invitations, accepting, ending; demo addresses work outside production only; settings per person, alarm settings kept when an older app saves only four, snooze only 5/10/15 (also a database rule) |
| `test_schema.py` (7), `test_errors_and_cors.py` (14), `test_health.py` (4) | Database constraints and append-only log; models match migrations; error format (never shows Python type names); CORS; configuration |

GitHub Actions runs the same suite on every push and pull request
(`.github/workflows/backend.yml`).

## 6. Open questions and limits

- **Consent for staff access (Issue 11).** Supervisors and admins can read all patients'
  data. Every view is logged and patients can see those views (`GET /me/access-log`), but
  whether patients must agree first is a policy question for the professor. If they must,
  add a `consent_given_at` to patients and check it in the admin routes.
- **Phone calls** are logged, not placed. Plugging in a provider such as Twilio means
  changing one function (`app/jobs/notify.py`).
- **Rate limits** are kept in memory, which is right for one API process. With several
  processes, move them to Redis.
- **Photos** are stored on the server's disk. Hosts with temporary disks need a persistent
  volume or a cloud bucket.
- **Cloud storage.** Files are on the server's disk today. A cloud bucket (S3, R2) is one
  new class in `services/storage.py`; hosts that wipe the disk on deploy need it, or a
  persistent volume.
- **Downloads by link** are not written to the access log (the link works without sign-in so
  phones can display it); handing out the link is logged for caregivers.
