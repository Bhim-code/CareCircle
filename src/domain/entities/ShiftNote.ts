/** One shift of the company's day, for example 07:00 to 15:00. */
export interface Shift {
  /** "HH:MM", the value the backend wants when a note is written. */
  readonly start: string;
  readonly end: string;
  /** Plain words, such as "7 am to 3 pm". */
  readonly label: string;
}

export type Mood = 'settled' | 'restless' | 'upset' | 'asleep';

/** A signed note a caregiver wrote about one patient for one shift. */
export interface ShiftNote {
  readonly id: string;
  readonly patientId: string;
  /** The day the shift started, YYYY-MM-DD. */
  readonly day: string;
  readonly shift: Shift;
  readonly mood: Mood | null;
  readonly text: string;
  readonly writtenAt: string;
  readonly writtenBy: string;
  /** As signed at the time. */
  readonly initials: string;
  readonly signature: string;
  /** Written more than two hours after the shift ended. */
  readonly late: boolean;
  /** Set when a supervisor corrected the note. */
  readonly correctedAt: string | null;
  readonly correctionReason: string | null;
}

/** What a caregiver sees when a shift starts. */
export interface Handover {
  readonly shifts: readonly Shift[];
  readonly currentShift: Shift;
  readonly lastNote: ShiftNote | null;
  /** Notes already written for the shift happening now. */
  readonly thisShift: readonly ShiftNote[];
}

export interface ShiftNoteInput {
  readonly shiftStart: string;
  readonly text: string;
  readonly mood: Mood | null;
}
