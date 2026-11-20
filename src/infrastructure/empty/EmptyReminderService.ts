import type { Reminder } from '../../domain/entities/Reminder';
import type { IReminderService } from '../../domain/services/IReminderService';

/** Used when no backend address is set (and not in demo mode): there are no reminders to show. */
export class EmptyReminderService implements IReminderService {
  async listForDay(_userId: string, _day: string): Promise<readonly Reminder[]> {
    return [];
  }

  async acknowledge(_userId: string, _reminderId: string): Promise<void> {
    // There are no reminders to confirm yet, so this should never be called.
    throw new Error('Reminders are not available yet.');
  }

  async skip(_userId: string, _reminderId: string): Promise<void> {
    throw new Error('Reminders are not available yet.');
  }
}
