# CareCircle admin panel

A web page for supervisors and administrators. Plain HTML, Tailwind CSS and vanilla
JavaScript, with no framework and nothing to build to run it.

## Run it

1. Start the API (see `backend/README.md`) and load the demo data: `python -m app.seed`
2. From this `admin/` folder, serve the page:

   ```bash
   python -m http.server 5500
   ```

3. Open http://localhost:5500 and sign in (password `demo1234`):
   - `sue@demo.carecircle.test`: supervisor of Harbour Home Care, with full control of it
   - `al@demo.carecircle.test`: admin (every company)
   Two demo people (`pat@`, `carl@`) are waiting for a role.

Patients and caregivers are refused; they use the app. The port must match
`CORS_ORIGINS` in `backend/.env` (5500 by default). To point at another API, edit
`config.js`.

## What it does

| Page | |
|---|---|
| Today | Every client's care tasks for a day: done, done late, skipped (with reason), missed, due, later; extra work by caregivers; mark done or skip; "Needs attention" filter |
| Patient: Medicines | Add a medicine (name, dosage, times, start and end), change its dosage, stop it; shows who added it. Patients cannot change their own medicines; linked caregivers can, in the app. |
| Patient: Care plan | Plan a client's daily tasks (time or any time, weekdays, instructions); change or remove them; shows who added each task. To let a caregiver add tasks from the app, tick "Add care tasks…" on their profile (or for the Caregiver role). Caregivers can add and edit their own tasks; only supervisors remove tasks. |
| People | Everyone in the company, with tabs (Waiting for a role, Patients, Caregivers, Supervisors). Each row: photo, role picker, on/off switch, Profile, Edit, Delete. "Add person" creates an account and emails a set-password link. |
| Profile | Photo, details (phone, date of birth, address, emergency contact, notes), role, permissions (from the role, plus extra ones for this person), history of every change |
| Roles & permissions | The roles on the left; the chosen role's permissions on the right, grouped by where they are used (Web app (admin panel), Mobile app, both), each with an on/off switch and an "x of y on" count. Only permissions that mean something for that kind of role are shown (patients and caregivers never use the web app). Changes wait in a bar at the bottom (Save changes / Undo) and are confirmed before saving. "New role" opens a dialog: name, who it is for (caregiver, patient, supervisor) and what to start from. The Platform owner and Manager roles always have everything; the Supervisor role is shared by every company, so only the platform owner changes it (a manager changes one supervisor on People); a lock marks roles you cannot change. |
| Person: Permissions | Ticked = what the person may do now. Untick to take a role permission away from only this person, tick to give an extra one; a confirmation lists the changes. Supervisors: patients and caregivers; managers (and the platform owner): supervisors too. Managers always have everything. |
| Overview | 7-day adherence circle, today's doses (taken, due, missed, upcoming), what needs attention, a line of the doses confirmed each day for the last 14 days (hover or use the arrow keys for a day's numbers; days with nothing due are gaps) compared with the week before, and totals, for your company (supervisor) or all companies (admin) |
| Patients | Search, then open a patient: details, medicines, adherence, and the caregivers who look after them. With "Assign caregivers to patients" (`links.manage`; on for supervisors by default, and only a manager or the platform owner can take it away or give it back): **Assign caregivers** (tick one or more caregivers of the same company; at once, no invitation) and **Remove**, after a check. Both people, and the company's other supervisors and managers, are told on their bell, phone and by email. |
| Caregivers | Every caregiver of the company, each with an on/off switch; open one to see the patients they look after, with **Assign to patients** (tick one or more) and **Remove** (`links.manage`) |
| Patient: Export records | A button on every patient (`records.export`): choose **Medicines**, **Care tasks** or **Shift notes**, **one month** or **a whole year**, and **PDF** (to print, sign or send) or **CSV** (for Excel). Medicines for a month is the medication administration record, with the initials of who gave each dose and a signature list; for a year, adherence by month. Each export is in the access log. When it is made, **Your file is ready** offers a **Download** button: a download you click is never blocked by the browser (a site starting several downloads on its own is). |
| Patient: Shift notes | A month of shift notes, newest first: date and shift, what the caregiver wrote (with their mood tag), and their signature. Shifts with no note show in red, notes written more than 2 hours late are marked, and **Correct** (`shiftnotes.correct`) changes a note with a reason; the caregiver's own words stay and they are told. |
| Signature (on a profile) | The person's initials and signature. Caregivers set theirs once, in the app; after that only a supervisor (or a manager, for supervisors) changes it with **Change**. Staff without one see **Set my signature** on their own profile. |
| Patient: Records | Written records, filtered by kind and dates, with CSV export |
| Patient: Reminders | Every dose and its status, with CSV export |
| Patient: Documents | Health documents |
| All accounts | Everyone in your company, filtered by role. Supervisors get an on/off switch on caregivers; admins on everyone (except themselves) and can change a person's company. |
| Companies | Platform owner only: create companies (family groups made at sign-up are marked "Family"), see their managers, supervisors, caregivers and patients, and their missed-dose alert times. A new company's first manager is added on People (Add person, role Manager, choose the company). |
| CareCircle logo | Platform owner only: upload the CareCircle logo (wide, with the name) and symbol (square), or go back to the built-in ones. The panel and the app load them from `GET /branding`, so a change needs no new app release. |
| Email | Platform owner only: whether email is set up (from `SMTP_*` in the server's `.env`), where it sends from, where password links go, and **Send a test email to me**, which says in plain words what went wrong (for example a wrong Gmail App Password). The password is never shown. |
| Company settings | Supervisors (permission `company.settings`): the company logo (shown at the top of the menu, on Companies and in the app), and when a dose counts as missed and the caregivers are alerted (default 10 minutes), and how much later the supervisors are alerted (default 5), and the **care shifts** caregivers write a note for (default 7 am to 3 pm, 3 pm to 11 pm, 11 pm to 7 am; a shift that ends before it starts runs overnight). The platform owner reaches it from Companies. |
| Notifications | A bell at the top right (icon only) with a red count. When something new arrives, the bell swings and a card drops down under it for 8 seconds (no motion if the computer asks for reduced motion). Click the bell for the latest six, mark them read, or open "See all notifications". For example "Sam's permissions changed", when a manager or supervisor changes what someone in the company may do, or assigns a caregiver; these are emailed too, "Ana missed a dose" when a dose is still not confirmed after the alert times, or "Incident recorded for Ana" when a caregiver or patient writes an incident record (who, when and how serious; what happened stays in the record). Incident and missed-dose notifications open the patient's records or reminders. |
| Live | The panel keeps a WebSocket open to the API (`/notifications/live`) and every page listens for the parts it shows. The bell rings the moment a notification is saved (and other open tabs update when you read them). Overview, Today, People, Patients, Caregivers, a profile, every patient tab (records, documents, medicines, reminders, care plan), Roles & permissions, Notifications, Companies and Company settings reload by themselves when someone else changes them, keeping your scroll place. They never reload while you type, while a dialog is open, or over changes you have not saved (a message says someone else changed the page). A green "Live" next to the date shows it is connected; it reconnects by itself, and the bell is still checked every 30 seconds. |
| Light and dark | The sun / moon button at the top right (and on the sign-in page). The choice is kept in this browser; without one, the panel follows the computer's setting. |
| Forgot password and Choose a password | Open to anyone, no sign-in. "Forgot your password?" on the sign-in page sends a reset link. The links in reset and new-account emails open `#/reset-password?token=…`, where people choose a password for the app or the panel; on a phone it also offers "Open in the app". A used or expired link says so and offers a new one. |
| Access log | Who looked at which patient's data and when, including refused attempts |

Every patient page and export is written to the access log by the API.

## Security

- The API enforces everything: a supervisor who edits the page still cannot change data.
- Data is always written into the page as text, never as HTML, so a record that contains
  `<script>` shows up as plain text. A strict Content-Security-Policy backs this up.
- Tokens live in `sessionStorage` and are gone when the tab closes. Sign-out ends the
  session on the server.
- No third-party requests: the font and CSS are served from this folder.
- When deployed, serve this folder over HTTPS and set `config.js` to the HTTPS API
  address. Also add that address to the `connect-src` and `img-src` entries of the
  Content-Security-Policy in `index.html` (for `connect-src`, also its `wss://` form,
  for the live updates).
- The live socket carries no personal data: only "something changed". The page then
  loads it through the normal API, with the normal permission checks.

## Changing the styles

Colours are CSS variables in `src/styles.css` (`:root` for light, `html.dark` for dark),
so a colour is changed in one place for both. `assets/theme.js` applies dark mode before
the page draws.

`assets/app.css` is built from Tailwind and committed, so nobody needs Node to run
the panel. After changing classes in `index.html` or `app.js`:

```bash
npm install
npm run build:css      # or: npm run watch:css while you work
```

Font: Atkinson Hyperlegible (SIL Open Font License, see `assets/fonts/`), chosen
for legibility.

Icons: line icons drawn inline from the `ICONS` list at the top of `app.js` (shapes from
the Lucide set, ISC licence), so the panel loads nothing from other sites. Use
`ic('name')` next to a label; an icon on its own (the row actions on People) needs an
`aria-label` and a `title`. The menu is grouped (Care, Team, Company). On a computer the
button at the left of the top bar slides it out of the way (the page widens and the logo
moves into the top bar) and back; the choice is remembered in that browser. On phones it is
a drawer that slides in from the left under the Menu button.

Style: flat and minimal for the care data (white tiles, one green, no shadows on content);
the Overview is a bento grid (one large adherence tile, a wide doses tile, attention and
count tiles); frosted glass (`.glass` in `src/styles.css`) only for layers that float over
the page, the top bar and the notification panel, so care data keeps full contrast.
