import type { PatientDose } from '../entities/PatientDose';

/**
 * The doses of the patients a caregiver looks after. A caregiver reads them and, with the
 * permission "medicines.give", records one as given or refused, signed with their initials.
 * Rejects with an error that has a `code`, for example "network", "not_due" or "signature_needed".
 */
export interface ICaregiverDoseService {
  /** Every linked patient's doses for one day (YYYY-MM-DD, phone local time), earliest first. */
  listForDay(day: string): Promise<readonly PatientDose[]>;
  /** The caregiver gave this dose. It counts as taken. Doing it again changes nothing. */
  give(doseId: string): Promise<void>;
  /** The patient refused this dose; `reason` is what they said or why. Never counted as missed. */
  refuse(doseId: string, reason: string): Promise<void>;
}
