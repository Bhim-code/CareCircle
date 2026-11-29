import type { AuthUser } from '../entities/AuthUser';
import type { Role } from '../entities/Role';

export interface SignUpInput {
  readonly name: string;
  readonly email: string;
  readonly password: string;
  /** Only a hint. The backend gives every new account the role "pending" until a supervisor decides. */
  readonly role?: Role;
  /**
   * Set for "I care for a family member": the backend creates this family group and makes the
   * signer its manager. No role is sent with it.
   */
  readonly family?: { readonly groupName: string };
}

export interface SignUpResult {
  /** The new user, when they are signed in straight away. */
  readonly user: AuthUser | null;
  /** True when the person must open a link in their email before signing in. */
  readonly needsEmailConfirmation: boolean;
  /**
   * True when a family group was created for a manager. Managers use the admin page, not
   * this app, so nobody is signed in here.
   */
  readonly familyCreated?: boolean;
}

export type Unsubscribe = () => void;

/**
 * Everything the app needs from an authentication backend.
 * Implementations: HttpAuthService (the CareCircle backend) and DemoAuthService (offline).
 * Every method rejects with AuthError.
 */
export interface IAuthService {
  getCurrentUser(): Promise<AuthUser | null>;
  signUp(input: SignUpInput): Promise<SignUpResult>;
  signIn(email: string, password: string): Promise<AuthUser>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  /**
   * Sets a new password with the token from the reset email. The server ends every session
   * of that account, so a person signed in on this phone is signed out here too.
   */
  confirmPasswordReset(token: string, newPassword: string): Promise<void>;
  /** Called whenever the signed-in user changes (sign in, sign out, expiry). */
  onAuthChange(listener: (user: AuthUser | null) => void): Unsubscribe;
  /**
   * Called when the server refused an action (403), which can mean a supervisor changed this
   * person's permissions. Optional: services without a server never refuse.
   */
  onPermissionDenied?(listener: () => void): Unsubscribe;
  /** Optional: runs when the sign-in ended because a supervisor turned the account off. */
  onAccountTurnedOff?(listener: () => void): Unsubscribe;
}
