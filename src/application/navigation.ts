import type { AuthUser } from '../domain/entities/AuthUser';
import type { IRolePolicy } from '../domain/policies/IRolePolicy';
import { DOCUMENTS_VIEW, MEDICINES_MANAGE, TASKS_VIEW, hasPermission } from './permissions';
import { addableKinds } from './recordEntries';

/** The parts of the app that appear in the tab bar and as shortcuts on Home. */
export interface Sections {
  /** Own medicines and reminders for a patient; the patients' medicines for anyone with "medicines.manage". */
  readonly medications: boolean;
  /** Care tasks: only with the backend's "tasks.view". */
  readonly tasks: boolean;
  /** Written records and documents: when the person may read or add either. */
  readonly records: boolean;
}

const NONE: Sections = { medications: false, tasks: false, records: false };

/**
 * Which sections a person gets. A section is shown only when something in it is allowed, so a
 * tab never leads to an "Access restricted" page. The kind of account (policy) decides what it
 * has by nature; the backend's permissions (GET /me) decide everything a supervisor can switch.
 */
export function sectionsFor(user: AuthUser | null | undefined, policy: IRolePolicy | null | undefined): Sections {
  if (!user || !policy) return NONE;
  const permissions = user.permissions;
  return {
    medications: policy.can('reminders.manage') || hasPermission(permissions, MEDICINES_MANAGE),
    tasks: hasPermission(permissions, TASKS_VIEW),
    records:
      policy.can('entries.view') || hasPermission(permissions, DOCUMENTS_VIEW) || addableKinds(permissions).length > 0,
  };
}
