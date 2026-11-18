import type { SignatureInput } from '../domain/entities/Signature';
import { describeServiceError } from './describeServiceError';

export const INITIALS_MAX = 4;
export const SIGNATURE_MIN = 2;
export const SIGNATURE_MAX = 60;

/** The code the backend uses when a record needs a signature the person has not set yet. */
export const SIGNATURE_NEEDED = 'signature_needed';

export interface SignatureProblems {
  readonly initials?: string;
  readonly signature?: string;
}

/** What is wrong with the typed initials and signature, or an empty object when they are fine. */
export function validateSignature(input: SignatureInput): SignatureProblems {
  const initials = input.initials.trim();
  const signature = input.signature.trim();
  const problems: { initials?: string; signature?: string } = {};
  if (initials === '') problems.initials = 'Enter your initials.';
  else if (initials.length > INITIALS_MAX) problems.initials = `Use at most ${INITIALS_MAX} letters.`;
  if (signature === '') problems.signature = 'Enter your signature.';
  else if (signature.length < SIGNATURE_MIN) problems.signature = `Use at least ${SIGNATURE_MIN} characters.`;
  else if (signature.length > SIGNATURE_MAX) problems.signature = `Use at most ${SIGNATURE_MAX} characters.`;
  return problems;
}

/** The input without stray spaces, ready to send. */
export function cleanSignature(input: SignatureInput): SignatureInput {
  return { initials: input.initials.trim().toUpperCase(), signature: input.signature.trim() };
}

function codeOf(error: unknown): string {
  return typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : '';
}

/** True when the server refused because the person has not set a signature yet. */
export function isSignatureNeeded(error: unknown): boolean {
  return codeOf(error) === SIGNATURE_NEEDED;
}

/** A sentence for a failed save. The server's own sentence for taken initials names other choices. */
export function describeSignatureError(error: unknown): string {
  switch (codeOf(error)) {
    case 'signature_locked':
      return 'Your signature is already set. Ask your supervisor if it needs to change.';
    case 'initials_taken': {
      const message = typeof (error as { message?: unknown }).message === 'string' ? (error as Error).message : '';
      const serverMessage = (error as { serverMessage?: unknown }).serverMessage === true;
      return serverMessage && message !== '' ? message : 'Someone in your company already uses those initials. Try others.';
    }
    default:
      return describeServiceError(error);
  }
}
