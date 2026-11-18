/** Who added a medicine: a caregiver or supervisor, or (for older ones) the patient. */
export interface MedicineAdder {
  readonly id: string;
  readonly name: string;
  /** "caregiver", "supervisor" or "patient". */
  readonly role: string;
}

/** A medicine a patient takes, with the times of day to take it. */
export interface Medicine {
  readonly id: string;
  /** The patient it is for. A caregiver sees the medicines of every patient they look after. */
  readonly patientId: string;
  readonly name: string;
  /** Free text such as "500 mg, 1 tablet with food", or null when none was written. */
  readonly dosage: string | null;
  /** Who added it, or null when the server does not say. */
  readonly addedBy: MedicineAdder | null;
  /** Times of day, 24-hour "HH:MM", earliest first. The same times every day. */
  readonly times: readonly string[];
  /** First day, as YYYY-MM-DD. */
  readonly startDate: string;
  /** Last day, as YYYY-MM-DD, or null when it carries on. */
  readonly endDate: string | null;
  /** When it was stopped (an ISO date-time), or null while it is still taken. */
  readonly stoppedAt: string | null;
}

/** What a caregiver fills in to add a medicine for a patient. */
export interface MedicineInput {
  readonly name: string;
  /** Free text, or null to leave it out. */
  readonly dosage: string | null;
  /** The patient it is for. Needed when the caregiver looks after more than one; otherwise null. */
  readonly patientId: string | null;
  readonly times: readonly string[];
  readonly startDate: string;
  readonly endDate: string | null;
}
