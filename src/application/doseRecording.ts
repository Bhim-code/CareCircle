import type { PatientDose } from '../domain/entities/PatientDose';
import { describeServiceError } from './describeServiceError';

/** How early the backend lets a caregiver record a dose, in minutes. */
export const RECORD_EARLY_MINUTES = 60;
export const REFUSAL_REASON_MAX = 200;

/** True when the dose is due within the next hour or already past, so the server will take it. */
export function canRecordNow(dose: PatientDose, now: Date): boolean {
  const minutesAhead = (new Date(dose.scheduledAt).getTime() - now.getTime()) / 60_000;
  return minutesAhead <= RECORD_EARLY_MINUTES;
}

/** A dose already marked as taken cannot be given again or refused. */
export function canRecordAgain(dose: PatientDose): boolean {
  return !dose.acknowledged;
}

/** What is wrong with the typed reason, or '' when it is fine. */
export function validateRefusal(reason: string): string {
  const text = reason.trim();
  if (text === '') return 'Write what the person said, or why.';
  if (text.length > REFUSAL_REASON_MAX) return `Use at most ${REFUSAL_REASON_MAX} characters.`;
  return '';
}

function codeOf(error: unknown): string {
  return typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : '';
}

/** True when the server refused because the caregiver has not set a signature yet. */
export function isSignatureNeededError(error: unknown): boolean {
  return codeOf(error) === 'signature_needed';
}

/** A sentence for a dose that could not be recorded. */
export function describeRecordError(error: unknown): string {
  switch (codeOf(error)) {
    case 'not_due':
      return `This dose is not due yet. You can record it up to ${RECORD_EARLY_MINUTES} minutes early.`;
    case 'already_taken':
      return 'This dose is already marked as taken.';
    case 'signature_needed':
      return 'Set your initials and signature first. Every record you make is signed with them.';
    case 'missing_permission':
      return 'Your account is not allowed to record doses.';
    default:
      return describeServiceError(error);
  }
}

/** How a dose was recorded. */
export type Recorded = 'given' | 'refused';

/** The list with one dose shown as recorded, so the screen is right before the server is asked again. */
export function applyRecorded(doses: readonly PatientDose[], doseId: string, how: Recorded): PatientDose[] {
  return doses.map((dose) =>
    dose.id !== doseId
      ? dose
      : how === 'given'
        ? { ...dose, acknowledged: true, skipped: false, serverStatus: 'acknowledged' as const, serverStatusAt: new Date().toISOString() }
        : { ...dose, acknowledged: false, skipped: true, serverStatus: 'skipped' as const, serverStatusAt: new Date().toISOString() },
  );
}
