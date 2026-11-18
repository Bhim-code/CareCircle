import type { AccountRole, Role } from './Role';

/** The company (or family group) a person belongs to, from GET /me. */
export interface UserCompany {
  readonly id: string;
  readonly name: string;
  /**
   * A signed link to the company's logo, or null when it has none. The link stops working after
   * about 15 minutes, so it is never saved: the app asks /me again for a fresh one.
   */
  readonly logoUri: string | null;
}

/** The signed-in person, as the rest of the app sees them. */
export interface AuthUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  /** "pending" until a supervisor approves the account. */
  readonly role: AccountRole;
  /**
   * What the backend lets this person do, such as "tasks.view" (from GET /me). Missing when the
   * backend did not say, which counts as nothing being allowed.
   */
  readonly permissions?: readonly string[];
  /** The name a supervisor gave the role, such as "Night nurse" (from GET /me). */
  readonly roleName?: string;
  /** The time zone the server holds for the person, such as America/St_Johns (from GET /me). */
  readonly timezone?: string;
  /** The company the person belongs to (from GET /me). Missing when they have none. */
  readonly company?: UserCompany;
  /**
   * Whether a patient may invite a caregiver from the app (from GET /me). False when a care company
   * assigns the caregivers. Missing when the backend did not say, which keeps the invite form.
   */
  readonly canInviteCaregivers?: boolean;
}

/** A person whose account has a role, so they may use the app. */
export type ApprovedUser = AuthUser & { readonly role: Role };

export function isApproved(user: AuthUser): user is ApprovedUser {
  return user.role !== 'pending';
}
