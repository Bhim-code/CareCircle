/** Where a reminder stands right now. The server works it out; the phone only fills in when it cannot ask. */
export type ReminderStatus = 'upcoming' | 'due' | 'acknowledged' | 'skipped' | 'missed';

/** One medicine to take at one time on one day. */
export interface Reminder {
  readonly id: string;
  readonly medicineName: string;
  /** When the medicine should be taken, as an ISO date-time string. */
  readonly scheduledAt: string;
  /** How much to take, as the care team wrote it, or null/missing when nothing was written. */
  readonly dosage?: string | null;
  /** True only after the person has pressed "I took it". Never guessed. */
  readonly acknowledged: boolean;
  /** True after the person pressed "Skip" on purpose. Not the same as missed. */
  readonly skipped?: boolean;
  /** The status the server worked out (GET /reminders), so the app and the admin panel agree. */
  readonly serverStatus?: ReminderStatus;
  /** When the server worked that status out, as an ISO date-time string. */
  readonly serverStatusAt?: string;
}
