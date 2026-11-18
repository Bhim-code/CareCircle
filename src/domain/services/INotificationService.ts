import type { NotificationList } from '../entities/AppNotification';

/** The signed-in person's notifications. Every method rejects with an error that has a `code`, for example "network". */
export interface INotificationService {
  /** The newest notifications, newest first, with the number still unread. */
  list(): Promise<NotificationList>;
  markRead(id: string): Promise<void>;
  markAllRead(): Promise<void>;
}
