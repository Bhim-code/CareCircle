import type { AppNotification, NotificationList } from '../../domain/entities/AppNotification';
import type { INotificationService } from '../../domain/services/INotificationService';
import { ApiClient } from './ApiClient';
import { ApiError } from './ApiError';

function badAnswer(): ApiError {
  return new ApiError(200, 'bad_response', 'The server sent something the app could not read.');
}

function text(value: unknown): string {
  if (typeof value !== 'string') throw badAnswer();
  return value;
}

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** Reads one notification as the backend sends it (NotificationOut in backend/app/api/routes/notifications.py). */
export function toNotification(value: unknown): AppNotification {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw badAnswer();
  const row = value as Record<string, unknown>;
  const aboutUserId = optionalText(row.aboutUserId);
  const actorName = optionalText(row.actorName);
  return {
    id: text(row.id),
    kind: text(row.kind),
    title: text(row.title),
    body: text(row.body),
    ...(aboutUserId ? { aboutUserId } : {}),
    ...(actorName ? { actorName } : {}),
    createdAt: text(row.createdAt),
    readAt: row.readAt === null || row.readAt === undefined ? null : text(row.readAt),
  };
}

/** Reads GET /notifications: `{ unread, items }`. */
export function toNotificationList(value: unknown): NotificationList {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw badAnswer();
  const answer = value as Record<string, unknown>;
  if (!Array.isArray(answer.items) || typeof answer.unread !== 'number') throw badAnswer();
  return { unread: Math.max(0, Math.floor(answer.unread)), items: answer.items.map(toNotification) };
}

/** The signed-in person's notifications on the CareCircle backend. */
export class HttpNotificationService implements INotificationService {
  constructor(private readonly api: ApiClient) {}

  async list(): Promise<NotificationList> {
    return toNotificationList(await this.api.get<unknown>('/notifications'));
  }

  async markRead(id: string): Promise<void> {
    await this.api.post<void>(`/notifications/${encodeURIComponent(id)}/read`);
  }

  async markAllRead(): Promise<void> {
    await this.api.post<void>('/notifications/read-all');
  }
}
