import type { AuthUser } from '../../domain/entities/AuthUser';
import { AuthError } from '../../domain/errors/AuthError';
import type {
  IAuthService,
  SignUpInput,
  SignUpResult,
  Unsubscribe,
} from '../../domain/services/IAuthService';

interface Account {
  user: AuthUser;
  password: string;
}

export interface DemoAccount {
  readonly label: string;
  readonly email: string;
  readonly password: string;
}

export const DEMO_PASSWORD = 'demo1234';

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { label: 'Patient', email: 'patient@demo.test', password: DEMO_PASSWORD },
  { label: 'Caregiver', email: 'caregiver@demo.test', password: DEMO_PASSWORD },
  // Shows the "Waiting for approval" screen. In the demo nobody approves it.
  { label: 'Waiting for approval', email: 'pending@demo.test', password: DEMO_PASSWORD },
];

type Listener = (user: AuthUser | null) => void;

/**
 * An in-memory IAuthService for running the app with no server. It is a
 * drop-in replacement for SupabaseAuthService, so every screen behaves the
 * same either way. Accounts are lost when the app reloads.
 */
export class DemoAuthService implements IAuthService {
  private readonly accounts = new Map<string, Account>();
  /** Addresses that signed up a family group. Their managers use the admin page, not this app. */
  private readonly familyManagers = new Set<string>();
  private readonly listeners = new Set<Listener>();
  private current: AuthUser | null = null;

  constructor(private readonly latencyMs = 300) {
    this.seed('Ana Patient', 'patient@demo.test', 'patient');
    this.seed('Sam Caregiver', 'caregiver@demo.test', 'caregiver');
    this.seed('Pia Pending', 'pending@demo.test', 'pending');
  }

  async getCurrentUser(): Promise<AuthUser | null> {
    return this.current;
  }

  async signUp(input: SignUpInput): Promise<SignUpResult> {
    await this.pause();
    const email = normalise(input.email);
    if (this.accounts.has(email) || this.familyManagers.has(email)) throw new AuthError('email_taken');

    if (input.family) {
      // Like the real backend: the signer becomes the group's manager, who is not signed in here.
      this.familyManagers.add(email);
      return { user: null, needsEmailConfirmation: false, familyCreated: true };
    }

    const user: AuthUser = {
      id: `demo-${this.accounts.size + 1}`,
      email,
      name: input.name.trim(),
      // Like the real backend: a new account waits for a supervisor, whatever role it asked for.
      role: 'pending',
      permissions: [],
    };
    this.accounts.set(email, { user, password: input.password });
    this.setCurrent(user);
    return { user, needsEmailConfirmation: false };
  }

  async signIn(email: string, password: string): Promise<AuthUser> {
    await this.pause();
    if (this.familyManagers.has(normalise(email))) throw new AuthError('staff_account');
    const account = this.accounts.get(normalise(email));
    if (!account || account.password !== password) {
      throw new AuthError('invalid_credentials');
    }
    this.setCurrent(account.user);
    return account.user;
  }

  async signOut(): Promise<void> {
    this.setCurrent(null);
  }

  async requestPasswordReset(_email: string): Promise<void> {
    await this.pause();
  }

  /** Demo accounts have fixed passwords, so there is nothing to reset. */
  async confirmPasswordReset(_token: string, _newPassword: string): Promise<void> {
    throw new AuthError('not_supported');
  }

  onAuthChange(listener: Listener): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private seed(name: string, email: string, role: AuthUser['role']): void {
    const user: AuthUser = {
      id: `demo-${email}`,
      email,
      name,
      role,
      permissions: demoPermissions(role),
      // A made-up company with no logo, so the home header can be tried without a server.
      ...(role === 'patient' || role === 'caregiver' ? { company: { id: 'demo-company', name: 'Harbour Home Care', logoUri: null } } : {}),
      // The demo patient can try the invitation flow. (The real backend says false for a patient of a care company.)
      ...(role === 'patient' ? { canInviteCaregivers: true } : {}),
    };
    this.accounts.set(email, { user, password: DEMO_PASSWORD });
  }

  private setCurrent(user: AuthUser | null): void {
    this.current = user;
    this.listeners.forEach((listener) => listener(user));
  }

  private pause(): Promise<void> {
    return this.latencyMs > 0
      ? new Promise((resolve) => setTimeout(resolve, this.latencyMs))
      : Promise.resolve();
  }
}

/** The same defaults the real backend gives each role. */
function demoPermissions(role: AuthUser['role']): readonly string[] {
  if (role === 'caregiver') {
    return ['tasks.view', 'tasks.complete', 'medicines.manage', 'medicines.give', 'shiftnotes.write', 'entries.write.behavioural', 'entries.write.incident', 'entries.write.medication'];
  }
  if (role === 'patient') {
    return ['tasks.view', 'documents.view', 'documents.upload', 'entries.write.medical', 'entries.write.incident', 'entries.write.medication'];
  }
  return [];
}

function normalise(email: string): string {
  return email.trim().toLowerCase();
}
