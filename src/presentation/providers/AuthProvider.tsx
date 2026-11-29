import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { ACCOUNT_UPDATED_NOTICE, checkApproval, type ApprovalCheck } from '../../application/approval';
import { describeAuthError } from '../../application/describeAuthError';
import { AuthError } from '../../domain/errors/AuthError';
import {
  checkSession,
  PERMISSION_DENIED_MIN_GAP_MS,
  SESSION_CHECK_INTERVAL_MS,
  SESSION_CHECK_MIN_GAP_MS,
} from '../../application/permissions';
import { policyFor } from '../../application/policies/policyFor';
import type { DemoAccount } from '../../infrastructure/demo/DemoAuthService';
import { isApproved, type ApprovedUser, type AuthUser } from '../../domain/entities/AuthUser';
import type { IRolePolicy } from '../../domain/policies/IRolePolicy';
import type { Role } from '../../domain/entities/Role';
import type { IAuthService, SignUpInput, SignUpResult } from '../../domain/services/IAuthService';
import type { IDevControls } from '../../domain/services/IDevControls';

/** "pending": signed in, but a supervisor has not approved the account yet. */
export type AuthStatus = 'loading' | 'signedOut' | 'pending' | 'signedIn';

/** Development-only helpers. The whole object is null in release builds. */
export interface DevTools {
  readonly isActive: boolean;
  enable(role?: Role): void;
  switchRole(role: Role): void;
  disable(): Promise<void>;
}

export interface AuthContextValue {
  readonly status: AuthStatus;
  /** The signed-in person, once their account has a role. Null while signed out or waiting. */
  readonly user: ApprovedUser | null;
  /** The person who signed in but is still waiting for a supervisor. */
  readonly pendingUser: AuthUser | null;
  /** A sentence for the sign-in screen when the backend ended a waiting person's sign-in. */
  readonly signedOutNotice: string | null;
  /** What the signed-in user may do. Null when signed out. */
  readonly policy: IRolePolicy | null;
  readonly isDemo: boolean;
  readonly demoAccounts: readonly DemoAccount[];
  readonly dev: DevTools | null;
  signIn(email: string, password: string): Promise<void>;
  signUp(input: SignUpInput): Promise<SignUpResult>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  /** Sets a new password from the reset email's token; signs this phone out if it was signed in. */
  confirmPasswordReset(token: string, newPassword: string): Promise<void>;
  /** Asks the backend again whether a waiting account has been approved. */
  checkApproval(): Promise<ApprovalCheck>;
  /** Shows a name the person just saved, without signing in again. */
  applyName(name: string): void;
  /** Asks the backend now what the person may do, and shows the answer (for example after a notification about permissions). */
  refreshAccount(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface AuthProviderProps {
  /** Injected, so tests and the demo backend can replace the real service. */
  service: IAuthService;
  isDemo?: boolean;
  demoAccounts?: readonly DemoAccount[];
  devControls?: IDevControls | null;
  /** Runs just before signing out, while the sign-in still works (for example to stop notifications). Must not throw. */
  beforeSignOut?: (userId: string) => Promise<void>;
  children: ReactNode;
}

export function AuthProvider({
  service,
  isDemo = false,
  demoAccounts = [],
  devControls = null,
  beforeSignOut,
  children,
}: AuthProviderProps) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [account, setAccount] = useState<AuthUser | null>(null);
  const [signedOutNotice, setSignedOutNotice] = useState<string | null>(null);
  const [, setDevTick] = useState(0);

  const apply = useCallback((next: AuthUser | null) => {
    setAccount(next);
    setStatus(next === null ? 'signedOut' : isApproved(next) ? 'signedIn' : 'pending');
    // A new sign-in or a new sign-out makes an old notice out of date.
    if (next !== null) setSignedOutNotice(null);
  }, []);

  // While someone is signed in, look again from time to time at what they may do, so a change a
  // supervisor makes reaches an app that is already open. A failed look changes nothing.
  const accountRef = useRef(account);
  accountRef.current = account;
  const lastLook = useRef(0);
  const looking = useRef(false);
  const signedIn = status === 'signedIn';
  // Looks at the account now. A failed look changes nothing; a look already running is not doubled.
  const refreshAccount = useCallback(async () => {
    const current = accountRef.current;
    if (looking.current || current === null) return;
    looking.current = true;
    lastLook.current = Date.now();
    try {
      const result = await checkSession(service, current);
      if (result.kind === 'changed') apply(result.user);
      else if (result.kind === 'signedOut') {
        // A more exact reason (such as a turned-off account) may already be showing.
        setSignedOutNotice((current) => current ?? ACCOUNT_UPDATED_NOTICE);
        apply(null);
      }
    } finally {
      looking.current = false;
    }
  }, [service, apply]);

  useEffect(() => {
    if (!signedIn) return;
    lastLook.current = Date.now();
    const timer = setInterval(() => void refreshAccount(), SESSION_CHECK_INTERVAL_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Date.now() - lastLook.current >= SESSION_CHECK_MIN_GAP_MS) void refreshAccount();
    });
    // A refused action (403) can mean a supervisor just took a permission away: look now, so the
    // screen stops offering it, instead of waiting for the next timed look.
    const stopDenied = service.onPermissionDenied?.(() => {
      if (Date.now() - lastLook.current >= PERMISSION_DENIED_MIN_GAP_MS) void refreshAccount();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
      stopDenied?.();
    };
  }, [signedIn, service, refreshAccount]);

  const user = account !== null && isApproved(account) ? account : null;
  const pendingUser = account !== null && !isApproved(account) ? account : null;

  // A supervisor turned the account off while it was signed in: the sign-in screen says whom to ask.
  useEffect(
    () => service.onAccountTurnedOff?.(() => setSignedOutNotice(describeAuthError(new AuthError('account_disabled')))),
    [service],
  );

  useEffect(() => {
    let active = true;
    const unsubscribe = service.onAuthChange((next) => {
      if (active) apply(next);
    });
    service
      .getCurrentUser()
      .then((current) => active && apply(current))
      .catch(() => active && apply(null));
    return () => {
      active = false;
      unsubscribe();
    };
  }, [service, apply]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      pendingUser,
      signedOutNotice,
      policy: user ? policyFor(user.role) : null,
      isDemo,
      demoAccounts,
      dev: devControls
        ? {
            isActive: devControls.isDevMode,
            enable: (role) => {
              devControls.enableDevMode(role);
              setDevTick((tick) => tick + 1);
            },
            switchRole: (role) => {
              devControls.switchDevRole(role);
              setDevTick((tick) => tick + 1);
            },
            disable: async () => {
              await devControls.disableDevMode();
              setDevTick((tick) => tick + 1);
            },
          }
        : null,
      signIn: async (email, password) => apply(await service.signIn(email, password)),
      signUp: async (input) => {
        const result = await service.signUp(input);
        if (result.user) apply(result.user);
        return result;
      },
      signOut: async () => {
        const who = accountRef.current;
        if (who && beforeSignOut) await beforeSignOut(who.id).catch(() => undefined);
        await service.signOut();
        setSignedOutNotice(null);
        apply(null);
      },
      requestPasswordReset: (email) => service.requestPasswordReset(email),
      confirmPasswordReset: (token, newPassword) => service.confirmPasswordReset(token, newPassword),
      applyName: (name) => setAccount((current) => (current === null ? current : { ...current, name })),
      refreshAccount,
      checkApproval: async () => {
        const result = await checkApproval(service);
        if (result.kind === 'signedOut') {
          // The backend signs a person out when a supervisor gives them a role.
          setSignedOutNotice(ACCOUNT_UPDATED_NOTICE);
          apply(null);
        } else if (result.kind === 'approved') {
          apply(result.user);
        }
        return result;
      },
    }),
    [status, user, pendingUser, signedOutNotice, isDemo, demoAccounts, devControls, service, apply, beforeSignOut, refreshAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>.');
  return context;
}
