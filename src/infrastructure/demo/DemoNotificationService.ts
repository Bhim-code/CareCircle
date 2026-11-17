import type { AppNotification, NotificationList } from '../../domain/entities/AppNotification';
import type { INotificationService } from '../../domain/services/INotificationService';

const HOUR = 3_600_000;

/** A few made-up notifications that can be read, so the screen can be tried without a backend. */
export class DemoNotificationService implements INotificationService {
  private items: AppNotification[];

  constructor(private readonly now: () => number = Date.now) {
    const at = (hoursAgo: number) => new Date(this.now() - hoursAgo * HOUR).toISOString();
    this.items = [
      {
        id: 'demo-note-1',
        kind: 'permissions.changed',
        title: 'Your permissions changed',
        body: 'Sue Supervisor changed what you may do in CareCircle. Given: Add and change care tasks.',
        actorName: 'Sue Supervisor',
        createdAt: at(2),
        readAt: null,
      },
      {
        id: 'demo-note-2',
        kind: 'permissions.changed',
        title: 'Your permissions changed',
        body: 'Sue Supervisor changed what you may do in CareCircle. Taken away: Upload health documents.',
        actorName: 'Sue Supervisor',
        createdAt: at(30),
        readAt: at(29),
      },
    ];
  }

  async list(): Promise<NotificationList> {
    return { unread: this.items.filter((item) => item.readAt === null).length, items: [...this.items] };
  }

  async markRead(id: string): Promise<void> {
    const stamp = new Date(this.now()).toISOString();
    this.items = this.items.map((item) => (item.id === id && item.readAt === null ? { ...item, readAt: stamp } : item));
  }

  async markAllRead(): Promise<void> {
    const stamp = new Date(this.now()).toISOString();
    this.items = this.items.map((item) => (item.readAt === null ? { ...item, readAt: stamp } : item));
  }
}
