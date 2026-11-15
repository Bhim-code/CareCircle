import { isRole, type Role } from '../domain/entities/Role';

/**
 * What a person can pick on the sign-up screen. "family" is not a role: it creates a family
 * group with the signer as its supervisor, so it never becomes an account role in the app.
 */
export const SIGN_UP_CHOICES = ['patient', 'caregiver', 'family'] as const;

export type SignUpChoice = (typeof SIGN_UP_CHOICES)[number];

export function isSignUpChoice(value: unknown): value is SignUpChoice {
  return typeof value === 'string' && (SIGN_UP_CHOICES as readonly string[]).includes(value);
}

/** The role to ask for. A family sign-up asks for none: the backend makes the signer a supervisor. */
export function requestedRole(choice: SignUpChoice): Role | undefined {
  return isRole(choice) ? choice : undefined;
}

export const MAX_GROUP_NAME_LENGTH = 80;

/** An error message, or undefined when the family group name is fine. */
export function validateGroupName(value: string): string | undefined {
  const name = value.trim();
  if (!name) return 'Enter a name for your family group, such as "The Hendersons".';
  if (name.length > MAX_GROUP_NAME_LENGTH) return `Use ${MAX_GROUP_NAME_LENGTH} characters or fewer.`;
  return undefined;
}
