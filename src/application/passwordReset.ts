import { type FieldError, validateConfirmation, validatePassword } from './validation/authValidators';

/** The token from the reset link (carecircle://reset-password?token=…), or null when it is missing. */
export function readResetToken(param: string | string[] | undefined): string | null {
  const value = Array.isArray(param) ? param[0] : param;
  const token = value?.trim() ?? '';
  // The backend accepts tokens up to 200 characters; anything else cannot be a real link.
  return token !== '' && token.length <= 200 ? token : null;
}

export interface NewPasswordErrors {
  readonly password?: string;
  readonly repeat?: string;
}

const MAX_PASSWORD_LENGTH = 128;

/** Checks the two fields before anything is sent: 8 to 128 characters, typed the same twice. */
export function validateNewPassword(password: string, repeat: string): NewPasswordErrors {
  let passwordError: FieldError = validatePassword(password);
  if (!passwordError && password.length > MAX_PASSWORD_LENGTH) {
    passwordError = `Use ${MAX_PASSWORD_LENGTH} characters or fewer.`;
  }
  const repeatError = validateConfirmation(password, repeat);
  return {
    ...(passwordError ? { password: passwordError } : {}),
    ...(repeatError ? { repeat: repeatError } : {}),
  };
}
