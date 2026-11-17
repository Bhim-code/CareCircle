import type { NotificationList } from '../../domain/entities/AppNotification';
import type { INotificationService } from '../../domain/services/INotificationService';

/** Used when no backend address is set (and not in demo mode): there are no notifications. */
export class EmptyNotificationService implements INotificationService {
  async list(): Promise<NotificationList> {
    return { unread: 0, items: [] };
  }

  async markRead(_id: string): Promise<void> {}

  async markAllRead(): Promise<void> {}
}
