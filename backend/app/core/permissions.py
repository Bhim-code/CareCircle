"""The permission list (fixed in code) and the default roles (editable in the panel).

Why fixed: each permission is checked by a specific endpoint, so a permission
that is not in this list would do nothing. What IS dynamic, and stored in the
database: which role has which permission, new roles, and extra permissions
given to one person (see roles / role_permissions / user_permissions).

To add a permission: add it here, check it in an endpoint, and add a migration
that inserts it (see migrations/versions/*_roles_permissions.py).
"""

# Section headings shown in the admin panel, saying which app the permission is used in.
WEB = "Web app (admin panel)"
RECORDS = "Mobile app: health records and documents"
TASKS = "Care tasks (mobile app and web app)"
MEDICINES = "Medicines (mobile app and web app)"
SHIFTS = "Shift notes (mobile app and web app)"
APP_OF_GROUP = {WEB: "web", RECORDS: "mobile", TASKS: "both", MEDICINES: "both", SHIFTS: "both"}

# code -> (group, plain description shown in the admin panel)
PERMISSIONS: dict[str, tuple[str, str]] = {
    # Admin panel
    "panel.access": (WEB, "Sign in to the admin panel"),
    "people.view": (WEB, "See the list of people and their profiles"),
    "people.create": (WEB, "Create accounts"),
    "people.edit": (WEB, "Edit profile details and photos"),
    "people.deactivate": (WEB, "Turn accounts off and on (delete = turn off)"),
    "roles.assign": (WEB, "Change a person's role"),
    "permissions.grant": (WEB, "Give or remove permissions for one person (supervisors: patients and caregivers; managers: supervisors too)"),
    "roles.manage": (WEB, "Create roles and choose their permissions"),
    "records.view": (WEB, "Open patients' records, reminders and documents"),
    "records.export": (WEB, "Export records and reminders to CSV"),
    "audit.view": (WEB, "See the access log"),
    "tasks.manage": (WEB, "Plan clients' daily care tasks"),
    "links.manage": (WEB, "Assign caregivers to patients, and remove them"),
    "company.settings": (WEB, "Change the company's settings, such as when a dose counts as missed"),
    "shiftnotes.correct": (WEB, "Correct shift notes, and change people's initials and signatures"),
    # App
    "entries.write.medical": (RECORDS, "Write medical records"),
    "entries.write.behavioural": (RECORDS, "Write behavioural records"),
    "entries.write.incident": (RECORDS, "Write incident records"),
    "entries.write.medication": (RECORDS, "Write medication records"),
    "documents.upload": (RECORDS, "Upload health documents (own, or for linked patients)"),
    "documents.view": (RECORDS, "Open health documents (own, or of linked patients)"),
    "tasks.view": (TASKS, "See the care plan and what was done each day"),
    "tasks.complete": (TASKS, "Mark care tasks done or skipped, and log extra work"),
    "medicines.manage": (MEDICINES, "Add medicines, change their dosage and stop them (linked patients in the app; the company's patients in the admin panel)"),
    "medicines.give": (MEDICINES, "Record a dose as given, or refused by the patient, for linked patients"),
    "shiftnotes.write": (SHIFTS, "Write and sign a note for each shift: how the client was"),
    "tasks.plan": (TASKS, "Add care tasks for linked clients from the app (and edit own ones; only supervisors remove tasks)"),
}

PANEL_PERMISSIONS = [code for code, (group, _) in PERMISSIONS.items() if group == WEB]

# Who does what:
# - admin (shown as "Platform owner"): above all companies; creates companies and each
#   company's first manager. Sees every company.
# - manager: runs one company; every permission there, and the only one (besides the
#   platform owner) who changes supervisors' permissions and roles.
# - supervisor: runs the care team of one company in the admin panel.
# What each kind of role means to the app. A role's kind decides the screens and data
# (a 'patient' kind has reminders; a 'caregiver' kind can be linked to patients);
# its permissions decide what the person may do.
KINDS = ("patient", "caregiver", "supervisor", "manager", "admin")

# The roles created at install time (api-contract.md "Who may do what").
DEFAULT_ROLES: list[dict] = [
    {"name": "Patient", "kind": "patient", "description": "Receives care and medicine reminders",
     "permissions": ["entries.write.medical", "entries.write.incident", "entries.write.medication",
                     "documents.upload", "documents.view", "tasks.view"]},
    {"name": "Caregiver", "kind": "caregiver", "description": "Looks after linked patients",
     "permissions": ["entries.write.behavioural", "entries.write.incident", "entries.write.medication",
                     "documents.upload", "documents.view", "tasks.view", "tasks.complete",
                     "medicines.manage", "medicines.give", "shiftnotes.write"]},
    {"name": "Supervisor", "kind": "supervisor", "description": "Runs the care team in the admin panel",
     "permissions": PANEL_PERMISSIONS + ["tasks.view", "tasks.complete", "medicines.manage", "medicines.give",
                                         "shiftnotes.write"]},
    {"name": "Manager", "kind": "manager",
     "description": "Runs one care company: every permission there, including supervisors' permissions",
     "permissions": list(PERMISSIONS)},
    {"name": "Platform owner", "kind": "admin",
     "description": "Above all companies: creates companies and their first manager",
     "permissions": list(PERMISSIONS)},
]
