import type { Handover, ShiftNote, ShiftNoteInput } from '../entities/ShiftNote';

/**
 * Shift notes for the patients a caregiver looks after. Every method rejects with an error that
 * has a `code`, for example "network", "signature_needed", "shift_not_started" or "shift_too_old".
 */
export interface IShiftNoteService {
  /** The shifts, the one happening now, and the last note written. */
  handover(patientId: string): Promise<Handover>;
  /** Notes from the last seven days, oldest first. */
  recent(patientId: string): Promise<readonly ShiftNote[]>;
  /** Writes and signs a note for a shift. */
  write(patientId: string, input: ShiftNoteInput): Promise<ShiftNote>;
}
