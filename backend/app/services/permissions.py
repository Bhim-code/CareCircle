"""Roles and permissions: who may do what, and the rules for changing it.

Effective permissions = (the role's permissions + the person's extra ones)
- the ones taken away from that person. An admin always has every permission.
Someone "pending" has none.

Guardrails (agreed with the team):
- Nobody changes their own role or permissions (including by editing their own role).
- Supervisors change the permissions of patients and caregivers (and their roles);
  only an admin changes a supervisor's, and nobody changes an admin's.
- The last active supervisor of a company cannot be demoted or turned off.
- Every change is written to account_changes (append-only), so an admin can see
  what happened and put it back.
"""

import uuid

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.core.permissions import PANEL_PERMISSIONS, PERMISSIONS
from app.core.security import utcnow
from app.db.models import (
    AccountChange,
    CareLink,
    Permission,
    Role,
    RolePermission,
    User,
    UserPermission,
    UserPermissionRevocation,
)
from app.services.auth import end_all_sessions


def role_permission_codes(db: Session, role_id: uuid.UUID | None) -> set[str]:
    if role_id is None:
        return set()
    return set(db.scalars(select(Permission.code).join(RolePermission)
                          .where(RolePermission.role_id == role_id)))


def extra_permission_codes(db: Session, user_id: uuid.UUID) -> set[str]:
    return set(db.scalars(select(Permission.code).join(UserPermission)
                          .where(UserPermission.user_id == user_id)))


def revoked_permission_codes(db: Session, user_id: uuid.UUID) -> set[str]:
    return set(db.scalars(select(Permission.code).join(UserPermissionRevocation)
                          .where(UserPermissionRevocation.user_id == user_id)))


# The platform owner has every permission everywhere; a manager every permission in their
# own company (where they may act is limited by company, elsewhere).
ALL_PERMISSIONS = ("admin", "manager")
# Who may change supervisors' and managers' roles and permissions.
RUNS_SUPERVISORS = ("admin", "manager")


def effective_permissions(db: Session, user: User) -> set[str]:
    if user.role == "pending" or not user.is_active:
        return set()
    if user.role in ALL_PERMISSIONS:
        return set(PERMISSIONS)
    return ((role_permission_codes(db, user.role_id) | extra_permission_codes(db, user.id))
            - revoked_permission_codes(db, user.id))


def has_permission(db: Session, user: User, code: str) -> bool:
    return code in effective_permissions(db, user)


def record_change(db: Session, user_id: uuid.UUID, actor_id: uuid.UUID | None, change: str,
                  before: dict | None, after: dict | None) -> None:
    db.add(AccountChange(user_id=user_id, changed_by=actor_id, change=change, before=before, after=after))


def _panel_only_for_staff(kind: str, codes: set[str]) -> None:
    """Admin panel permissions mean nothing for patients and caregivers (they cannot open it)."""
    if kind in ("patient", "caregiver") and codes & set(PANEL_PERMISSIONS):
        raise ApiError(422, "Admin panel permissions are only for supervisor roles.",
                       fields={"permissions": "Only for supervisor roles."})


def _not_self(actor: User, target: User, what: str) -> None:
    if actor.id == target.id:
        raise ApiError(403, f"You cannot change your own {what}. Ask your manager.",
                       code="not_self")


def _keeps_a_supervisor(db: Session, target: User) -> None:
    """Refuse if target is the last active supervisor or manager of their company: someone
    must still be able to run it from the admin panel."""
    if target.role not in ("supervisor", "manager") or not target.is_active:
        return
    others = db.scalar(select(func.count()).where(
        User.role.in_(("supervisor", "manager")), User.is_active.is_(True), User.id != target.id,
        User.organization_id.is_not_distinct_from(target.organization_id)))
    if not others:
        raise ApiError(409, "This is the last active supervisor or manager of the company. "
                            "Make someone else a supervisor or manager first.", code="last_supervisor")


def _role_info(db: Session, role_id: uuid.UUID | None) -> dict | None:
    role = db.get(Role, role_id) if role_id else None
    return {"id": str(role.id), "name": role.name, "kind": role.kind} if role else None


def assign_role(db: Session, actor: User, target: User, role: Role) -> None:
    """Give someone a role. Changing kind ends care links that no longer fit and signs them out."""
    _not_self(actor, target, "role")
    if role.kind == "admin" and actor.role != "admin":
        raise ApiError(403, "Only the platform owner can make someone a platform owner.")
    if (role.kind in ("supervisor", "manager") or target.role in ("supervisor", "manager")) \
            and actor.role not in RUNS_SUPERVISORS:
        raise ApiError(403, "Only a manager can make someone a supervisor or manager, "
                            "or change a supervisor's role.", code="not_allowed")
    if target.role_id == role.id:
        return
    old_kind = target.role
    if old_kind in ("supervisor", "manager") and role.kind not in ("supervisor", "manager"):
        _keeps_a_supervisor(db, target)
    if role.kind in ("supervisor", "manager") and target.organization_id is None:
        if actor.organization_id is None:
            raise ApiError(422, f"Put this person in a company before making them a {role.kind}.",
                           fields={"roleId": "No company yet."})
        target.organization_id = actor.organization_id
    if role.kind == "admin":
        target.organization_id = None

    before = {"role": _role_info(db, target.role_id), "kind": old_kind}
    target.role_id = role.id
    target.role = role.kind
    target.requested_role = None
    # Removals were made against the old role; the new role starts clean.
    db.execute(delete(UserPermissionRevocation).where(UserPermissionRevocation.user_id == target.id))
    if old_kind != role.kind and old_kind != "pending":
        # A patient's caregivers, or a caregiver's patients, no longer apply.
        db.execute(update(CareLink).where(
            CareLink.status != "ended",
            (CareLink.patient_id == target.id) | (CareLink.caregiver_id == target.id))
            .values(status="ended", ended_at=utcnow(), ended_by=actor.id))
    end_all_sessions(db, target.id)  # their app must load the new role
    record_change(db, target.id, actor.id, "role", before,
                  {"role": _role_info(db, role.id), "kind": role.kind})


def may_manage_permissions_of(actor: User, target: User) -> str | None:
    """None if the actor may change the target's own permissions, else the reason why not."""
    if actor.id == target.id:
        return "You cannot change your own permissions. Ask another supervisor or an admin."
    if target.role == "admin":
        return "The platform owner always has every permission."
    if target.role == "manager":
        return "Managers always have every permission in their company."
    if target.role == "pending":
        return "Give this person a role first."
    if target.role == "supervisor" and actor.role not in RUNS_SUPERVISORS:
        return "Only a manager can change a supervisor's permissions."
    return None


def set_person_permissions(db: Session, actor: User, target: User, extra: set[str],
                           revoked: set[str] | None = None) -> tuple[set[str], set[str]]:
    """Set one person's extra permissions and the role permissions taken away from them.
    revoked=None keeps the ones taken away now. Returns (given, removed): how their
    effective permissions changed."""
    reason = may_manage_permissions_of(actor, target)
    if reason:
        code = "not_self" if actor.id == target.id else "not_allowed"
        raise ApiError(422 if target.role == "pending" else 403, reason, code=code)
    unknown = (extra | (revoked or set())) - set(PERMISSIONS)
    if unknown:
        raise ApiError(422, fields={"permissions": f"Unknown: {', '.join(sorted(unknown))}"})
    from_role = role_permission_codes(db, target.role_id)
    extra = extra - from_role  # already theirs through the role
    _panel_only_for_staff(target.role, extra)
    revoked = revoked_permission_codes(db, target.id) if revoked is None else set(revoked)
    outside_role = revoked - from_role
    if outside_role:
        raise ApiError(422, fields={"revoked": f"Not in their role: {', '.join(sorted(outside_role))}"})
    if target.role == "supervisor" and "panel.access" in revoked:
        raise ApiError(422, "A supervisor needs to sign in to the web app. Turn the account off instead.",
                       fields={"revoked": "Keep 'Sign in to the admin panel'."})
    before_extra = extra_permission_codes(db, target.id)
    before_revoked = revoked_permission_codes(db, target.id)
    if before_extra == extra and before_revoked == revoked:
        return set(), set()
    before = effective_permissions(db, target)
    ids = dict(db.execute(select(Permission.code, Permission.id)
                          .where(Permission.code.in_(extra | revoked))).all())
    db.execute(delete(UserPermission).where(UserPermission.user_id == target.id))
    for code in sorted(extra):
        db.add(UserPermission(user_id=target.id, permission_id=ids[code], granted_by=actor.id))
    db.execute(delete(UserPermissionRevocation).where(UserPermissionRevocation.user_id == target.id))
    for code in sorted(revoked):
        db.add(UserPermissionRevocation(user_id=target.id, permission_id=ids[code], revoked_by=actor.id))
    db.flush()
    after = effective_permissions(db, target)
    record_change(db, target.id, actor.id, "permissions",
                  {"extra": sorted(before_extra), "revoked": sorted(before_revoked)},
                  {"extra": sorted(extra), "revoked": sorted(revoked)})
    return after - before, before - after


def set_extra_permissions(db: Session, actor: User, target: User, codes: set[str]) -> None:
    """Older form: only the extra permissions (what was taken away stays)."""
    set_person_permissions(db, actor, target, codes)


def set_active(db: Session, actor: User, target: User, active: bool) -> None:
    if actor.id == target.id and not active:
        raise ApiError(422, "You cannot turn off your own account.", fields={"isActive": "Not for yourself."})
    if target.is_active == active:
        return
    if not active:
        _keeps_a_supervisor(db, target)
        end_all_sessions(db, target.id)
    target.is_active = active
    record_change(db, target.id, actor.id, "active", {"isActive": not active}, {"isActive": active})


def set_role_permissions(db: Session, actor: User, role: Role, codes: set[str]) -> None:
    """Change what a role can do. Not your own role (that would change your own permissions)."""
    if role.kind in ALL_PERMISSIONS:
        raise ApiError(403, "This role always has every permission.")
    # Roles are shared by every company, so only the platform owner changes supervisor
    # roles; a manager changes what one of their supervisors may do on People.
    if role.kind == "supervisor" and actor.role != "admin":
        raise ApiError(403, "Supervisor roles are shared by every company, so only the platform owner "
                            "changes them. Change one supervisor's permissions on People instead.",
                       code="not_allowed")
    if actor.role_id == role.id:
        raise ApiError(403, "You cannot change the permissions of your own role.", code="not_self")
    unknown = codes - set(PERMISSIONS)
    if unknown:
        raise ApiError(422, fields={"permissions": f"Unknown: {', '.join(sorted(unknown))}"})
    _panel_only_for_staff(role.kind, codes)
    if role.kind == "supervisor" and "panel.access" not in codes:
        raise ApiError(422, fields={"permissions": "A supervisor role needs 'panel.access'."})
    before = sorted(role_permission_codes(db, role.id))
    db.execute(delete(RolePermission).where(RolePermission.role_id == role.id))
    ids = db.scalars(select(Permission.id).where(Permission.code.in_(codes)))
    for pid in ids:
        db.add(RolePermission(role_id=role.id, permission_id=pid))
    # Logged against the person who made the change (roles are not people).
    record_change(db, actor.id, actor.id, "role_permissions",
                  {"role": role.name, "permissions": before}, {"role": role.name, "permissions": sorted(codes)})
