import type { AuthUser, UserCompany } from '../../domain/entities/AuthUser';
import { isRole } from '../../domain/entities/Role';
import { AuthError } from '../../domain/errors/AuthError';
import type {
  IAuthService,
  SignUpInput,
  SignUpResult,
  Unsubscribe,
} from '../../domain/services/IAuthService';
import { ApiClient } from './ApiClient';
import { ApiError } from './ApiError';
import { mapApiAuthError } from './mapApiError';

type Listener = (user: AuthUser | null) => void;

/** What the backend sends for a person (see UserOut in backend/app/schemas/auth.py). */
interface UserDto {
  id?: unknown;
  email?: unknown;
  name?: unknown;
  role?: unknown;
  permissions?: unknown;
  roleName?: unknown;
  timezone?: unknown;
  company?: unknown;
  canInviteCaregivers?: unknown;
}

/** What sign-in and sign-up answer with (SessionOut). */
interface SessionDto {
  accessToken?: unknown;
  refreshToken?: unknown;
  user?: UserDto;
}

/** The list of permission names from /me, or undefined if it is missing or not a list of text. */
function readPermissions(value: unknown): readonly string[] | undefined {
  return Array.isArray(value) && value.every((item) => typeof item === 'string') ? (value as string[]) : undefined;
}

/**
 * The company from /me: { id, name, logoUri }. Missing, null or unreadable means no company, so a
 * strange answer never stops the person from signing in. The logo link is made absolute.
 */
function readCompany(value: unknown, absoluteUrl: (link: string) => string): UserCompany | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== 'string' || typeof row.name !== 'string' || row.name.trim() === '') return undefined;
  const logo = typeof row.logoUri === 'string' && row.logoUri.trim() !== '' ? absoluteUrl(row.logoUri) : null;
  return { id: row.id, name: row.name.trim(), logoUri: logo };
}

/** The answer to "may this patient invite a caregiver?" from /me. Anything but true or false means the backend did not say. */
function readCanInvite(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

/** The phone's own time zone, such as America/St_Johns. Undefined if the phone will not say. */
export function deviceTimeZone(): string | undefined {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone !== '' ? zone : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Sign-in, sign-up, sign-out and password reset against the CareCircle backend.
 * Interchangeable with DemoAuthService: every method
 * rejects with AuthError, so no screen needs to change.
 */
export class HttpAuthService implements IAuthService {
  private readonly listeners = new Set<Listener>();
  private readonly turnedOffListeners = new Set<() => void>();

  constructor(
    private readonly api: ApiClient,
    private readonly timeZone: () => string | undefined = deviceTimeZone,
  ) {
    // The backend refused to renew the sign-in (for example, it was ended on another device).
    // When a supervisor turned the account off, say so first, so the sign-in screen can explain.
    api.onSessionExpired((reason) => {
      if (reason === 'account_disabled') for (const listener of [...this.turnedOffListeners]) listener();
      this.announce(null);
    });
  }

  async getCurrentUser(): Promise<AuthUser | null> {
    if (!(await this.api.hasSession())) return null;
    try {
      const me = await this.api.get<UserDto>('/me');
      return this.toAuthUser(me);
    } catch (error) {
      // The client already forgot the tokens and told the listeners.
      if (error instanceof ApiError && (error.code === 'session_expired' || error.status === 401)) {
        return null;
      }
      // No signal at launch: keep the tokens so the next launch can still sign in by itself.
      throw mapApiAuthError(error);
    }
  }

  async signUp(input: SignUpInput): Promise<SignUpResult> {
    const session = await this.call<SessionDto>('/auth/sign-up', buildSignUpBody(input, this.timeZone()));
    if (input.family) return this.finishFamilySignUp(session);
    const user = await this.start(session);
    // The backend signs the person in straight away: there is no email to confirm.
    return { user, needsEmailConfirmation: false };
  }

  /**
   * The signer of a family group is its manager, and managers use the admin page. start()
   * ends that session on the server and refuses it as a staff account: for a family sign-up
   * that is the expected outcome, not an error. Any other answer (the backend giving the
   * account a role this app can use) carries on as a normal sign-up.
   */
  private async finishFamilySignUp(session: SessionDto): Promise<SignUpResult> {
    try {
      const user = await this.start(session);
      return { user, needsEmailConfirmation: false };
    } catch (error) {
      if (error instanceof AuthError && error.code === 'staff_account') {
        return { user: null, needsEmailConfirmation: false, familyCreated: true };
      }
      throw error;
    }
  }

  async signIn(email: string, password: string): Promise<AuthUser> {
    const session = await this.call<SessionDto>('/auth/sign-in', { email: email.trim(), password });
    return this.start(session);
  }

  async signOut(): Promise<void> {
    // Tell the server so the tokens stop working, but never let a bad connection
    // keep the person signed in on this phone.
    try {
      if (await this.api.hasSession()) await this.api.post('/auth/sign-out');
    } catch {
      // Ignored on purpose: signing out on this phone must always work.
    }
    await this.api.forgetTokens();
    this.announce(null);
  }

  async requestPasswordReset(email: string): Promise<void> {
    await this.call<void>('/auth/password-reset', { email: email.trim() });
  }

  async confirmPasswordReset(token: string, newPassword: string): Promise<void> {
    await this.call<void>('/auth/password-reset/confirm', { token, newPassword });
    // The server has ended every session of that account. If it was this phone's, forget it now.
    if (await this.api.hasSession()) {
      await this.api.forgetTokens();
      this.announce(null);
    }
  }

  onAuthChange(listener: Listener): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** A call made while signed out, with the backend's errors turned into AuthErrors. */
  private async call<T>(path: string, body: unknown): Promise<T> {
    try {
      return await this.api.post<T>(path, body, { auth: false });
    } catch (error) {
      throw mapApiAuthError(error);
    }
  }

  /** Keeps the tokens from a new session and tells the app who signed in. */
  private async start(session: SessionDto): Promise<AuthUser> {
    if (typeof session.accessToken !== 'string' || typeof session.refreshToken !== 'string') {
      throw new AuthError('unknown');
    }
    // Check the account before keeping anything, so a refused account leaves nothing behind.
    const user = this.toAuthUserOrRefuse(session.user);
    if (user instanceof AuthError) {
      await this.endRefusedSession(session.accessToken, session.refreshToken);
      throw user;
    }
    await this.api.saveTokens({ accessToken: session.accessToken, refreshToken: session.refreshToken });
    // Sign-in does not say what the person may do, but /me does.
    const complete = await this.withPermissions(user);
    this.announce(complete);
    return complete;
  }

  /** The server made a session for an account the app cannot use. End it there as well. */
  private async endRefusedSession(accessToken: string, refreshToken: string): Promise<void> {
    try {
      await this.api.saveTokens({ accessToken, refreshToken });
      await this.api.post('/auth/sign-out');
    } catch {
      // Best effort. The tokens are forgotten below either way.
    }
    await this.api.forgetTokens();
  }

  /** Asks /me what the person may do. If that fails the person simply has no extra permissions yet. */
  private async withPermissions(user: AuthUser): Promise<AuthUser> {
    if (user.permissions) return user;
    try {
      const me = await this.api.get<UserDto>('/me');
      const permissions = readPermissions(me.permissions);
      const roleName = typeof me.roleName === 'string' && me.roleName.trim() !== '' ? me.roleName.trim() : undefined;
      const company = readCompany(me.company, (link) => this.api.absoluteUrl(link));
      const canInviteCaregivers = readCanInvite(me.canInviteCaregivers);
      return {
        ...user,
        ...(permissions ? { permissions } : {}),
        ...(roleName ? { roleName } : {}),
        ...(company ? { company } : {}),
        ...(canInviteCaregivers !== undefined ? { canInviteCaregivers } : {}),
      };
    } catch {
      return user;
    }
  }

  private toAuthUser(dto: UserDto): AuthUser {
    const user = this.toAuthUserOrRefuse(dto);
    if (user instanceof AuthError) throw user;
    return user;
  }

  /**
   * Builds the person from the backend's answer. The role always comes from the
   * backend and is never guessed. Staff roles belong on the admin page, and "pending"
   * means a supervisor has not decided yet.
   */
  private toAuthUserOrRefuse(dto: UserDto | undefined): AuthUser | AuthError {
    if (
      !dto ||
      typeof dto.id !== 'string' ||
      typeof dto.email !== 'string' ||
      typeof dto.name !== 'string'
    ) {
      return new AuthError('profile_unavailable');
    }
    if (isStaffRole(dto.role)) return new AuthError('staff_account');
    // Waiting for a supervisor: the person is signed in, but the app shows only the waiting screen.
    if (dto.role !== 'pending' && !isRole(dto.role)) return new AuthError('profile_unavailable');
    const permissions = readPermissions(dto.permissions);
    const roleName = typeof dto.roleName === 'string' && dto.roleName.trim() !== '' ? dto.roleName.trim() : undefined;
    const company = readCompany(dto.company, (link) => this.api.absoluteUrl(link));
    const timezone = typeof dto.timezone === 'string' && dto.timezone.trim() !== '' ? dto.timezone.trim() : undefined;
    const canInviteCaregivers = readCanInvite(dto.canInviteCaregivers);
    return {
      id: dto.id,
      email: dto.email,
      name: dto.name,
      role: dto.role,
      ...(permissions ? { permissions } : {}),
      ...(roleName ? { roleName } : {}),
      ...(timezone ? { timezone } : {}),
      ...(company ? { company } : {}),
      ...(canInviteCaregivers !== undefined ? { canInviteCaregivers } : {}),
    };
  }

  onPermissionDenied(listener: () => void): () => void {
    return this.api.onPermissionDenied(listener);
  }

  onAccountTurnedOff(listener: () => void): Unsubscribe {
    this.turnedOffListeners.add(listener);
    return () => {
      this.turnedOffListeners.delete(listener);
    };
  }

  private announce(user: AuthUser | null): void {
    for (const listener of [...this.listeners]) listener(user);
  }
}

/** Accounts for the admin page, not the app: the platform owner, managers and supervisors. */
export function isStaffRole(role: unknown): boolean {
  return role === 'admin' || role === 'manager' || role === 'supervisor';
}

/**
 * What POST /auth/sign-up is sent. A family sign-up sends `accountType: 'family'` and
 * `familyName`: the backend creates the family group and makes the signer its manager, an
 * admin-page account, so the app reports the group as created instead of signing in.
 */
export function buildSignUpBody(input: SignUpInput, timezone: string | undefined): Record<string, unknown> {
  return {
    name: input.name.trim(),
    email: input.email.trim(),
    password: input.password,
    ...(input.family ? { accountType: 'family', familyName: input.family.groupName.trim() } : {}),
    ...(input.role && !input.family ? { role: input.role } : {}),
    ...(timezone ? { timezone } : {}),
  };
}
