import type { ReminderStatus } from '../domain/entities/Reminder';

/** The server's status names, as GET /reminders sends them, in the app's words. */
export function fromServerStatus(value: unknown): ReminderStatus | undefined {
  switch (value) {
    case 'upcoming':
    case 'due':
    case 'skipped':
    case 'missed':
      return value;
    case 'taken':
      return 'acknowledged';
    default:
      return undefined;
  }
}
