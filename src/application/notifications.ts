import type { AppNotification, NotificationList } from '../domain/entities/AppNotification';
import { describeServiceError } from './describeServiceError';
import { dayLabel } from './accessLog';

/** How often the app asks the server for new notifications while it is open, in milliseconds. */
export const NOTIFICATIONS_CHECK_INTERVAL_MS = 2 * 60_000;
/** The app does not ask again if it asked less than this long ago (for example when it comes back to the front). */
export const NOTIFICATIONS_MIN_GAP_MS = 20_000;

/** The notification kind the backend uses when somebody's permissions change. */
export const PERMISSIONS_CHANGED = 'permissions.changed';

/** A sentence for a failed load or mark-as-read. */
export function describeNotificationError(error: unknown): string {
  const message = describeServiceError(error);
  return message === 'We could not save that. Please try again.' ? 'We could not load your notifications. Please try again.' : message;
}

/** The unread number to show: never negative, and "99+" past ninety-nine. */
export function unreadLabel(unread: number): string {
  if (!Number.isFinite(unread) || unread <= 0) return '';
  return unread > 99 ? '99+' : String(Math.floor(unread));
}

/** A sentence for the Home screen's link, for example "2 new notifications". */
export function summarizeUnread(unread: number): string {
  if (unread <= 0) return 'No new notifications';
  return unread === 1 ? '1 new notification' : `${unread} new notifications`;
}

/** The list after one notification was read here. Reading an already read one changes nothing. */
export function withRead(list: NotificationList, id: string, now: Date): NotificationList {
  let changed = false;
  const items = list.items.map((item) => {
    if (item.id !== id || item.readAt !== null) return item;
    changed = true;
    return { ...item, readAt: now.toISOString() };
  });
  return changed ? { unread: Math.max(0, list.unread - 1), items } : list;
}

/** The list after everything was read here. */
export function withAllRead(list: NotificationList, now: Date): NotificationList {
  if (list.unread === 0 && list.items.every((item) => item.readAt !== null)) return list;
  const stamp = now.toISOString();
  return { unread: 0, items: list.items.map((item) => (item.readAt === null ? { ...item, readAt: stamp } : item)) };
}

/**
 * True when the list holds an unread notification the app had not seen before. A new one can
 * mean a supervisor changed what the person may do, so the app looks at the account again.
 * `known` is the set of ids from the earlier look; with none (the first look) nothing is new.
 */
export function hasNewUnread(known: ReadonlySet<string> | null, list: NotificationList): boolean {
  if (known === null) return false;
  return list.items.some((item) => item.readAt === null && !known.has(item.id));
}

/** The ids in a list, for the next comparison. */
export function idsOf(list: NotificationList): Set<string> {
  return new Set(list.items.map((item) => item.id));
}

/** Notifications under one heading such as "Today". */
export interface NotificationDay {
  readonly label: string;
  readonly items: readonly AppNotification[];
}

/** Groups notifications (already newest first) by the day they were made, keeping the order. */
export function groupNotificationsByDay(items: readonly AppNotification[], now: Date): NotificationDay[] {
  const days: { label: string; items: AppNotification[] }[] = [];
  for (const item of items) {
    const label = dayLabel(item.createdAt, now);
    const last = days[days.length - 1];
    if (last && last.label === label) last.items.push(item);
    else days.push({ label, items: [item] });
  }
  return days;
}

/** Whether a notification is about someone's permissions, which the account must be looked at again for. */
export function isAboutPermissions(notification: AppNotification): boolean {
  return notification.kind === PERMISSIONS_CHANGED;
}

/** The screen a tapped push from the server opens. */
export type PushDestination = '/notifications' | '/medications';

/**
 * Where a tapped push goes. The backend's medicine push is titled "CareCircle" and talks about a
 * medicine; every other push (permission changes) belongs on the notifications screen.
 */
export function destinationForPush(content: { readonly title?: string | null; readonly body?: string | null }): PushDestination {
  const title = (content.title ?? '').trim();
  const body = (content.body ?? '').toLowerCase();
  return title === 'CareCircle' && body.includes('medicine') ? '/medications' : '/notifications';
}
