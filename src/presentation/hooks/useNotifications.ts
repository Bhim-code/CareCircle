import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { NotificationList } from '../../domain/entities/AppNotification';
import type { INotificationService } from '../../domain/services/INotificationService';
import {
  describeNotificationError,
  hasNewUnread,
  idsOf,
  NOTIFICATIONS_CHECK_INTERVAL_MS,
  NOTIFICATIONS_MIN_GAP_MS,
  withAllRead,
  withRead,
} from '../../application/notifications';

export type NotificationsStatus = 'loading' | 'ready' | 'error';

const NOTHING: NotificationList = { unread: 0, items: [] };

/**
 * Keeps the person's notifications up to date while the app is open: loads them, asks again from
 * time to time and when the app comes back to the front, and marks them as read. When a new unread
 * one shows up, `onNewUnread` runs (the app looks at the account again, because the new one can
 * mean the person's permissions changed).
 */
export function useNotifications(service: INotificationService, userId: string, onNewUnread: () => void) {
  const [status, setStatus] = useState<NotificationsStatus>('loading');
  const [list, setList] = useState<NotificationList>(NOTHING);
  const [message, setMessage] = useState('');
  const known = useRef<Set<string> | null>(null);
  const lastLoad = useRef(0);
  const loading = useRef(false);
  const listRef = useRef(list);
  listRef.current = list;
  const onNewUnreadRef = useRef(onNewUnread);
  onNewUnreadRef.current = onNewUnread;
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    lastLoad.current = Date.now();
    const mine = generation.current;
    try {
      const loaded = await service.list();
      if (mine !== generation.current) return;
      if (hasNewUnread(known.current, loaded)) onNewUnreadRef.current();
      known.current = idsOf(loaded);
      setList(loaded);
      setStatus('ready');
    } catch (error) {
      if (mine !== generation.current) return;
      // A failed look in the background keeps what the person already sees.
      if (known.current === null) {
        setMessage(describeNotificationError(error));
        setStatus('error');
      }
    } finally {
      loading.current = false;
    }
  }, [service]);

  // A different person (or none) starts from nothing.
  useEffect(() => {
    generation.current += 1;
    known.current = null;
    loading.current = false;
    setList(NOTHING);
    setMessage('');
    if (!userId) {
      setStatus('ready');
      return;
    }
    setStatus('loading');
    void refresh();
  }, [userId, refresh]);

  useEffect(() => {
    if (!userId) return;
    const timer = setInterval(() => void refresh(), NOTIFICATIONS_CHECK_INTERVAL_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Date.now() - lastLoad.current >= NOTIFICATIONS_MIN_GAP_MS) void refresh();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [userId, refresh]);

  const markRead = useCallback(
    async (id: string) => {
      const before = listRef.current;
      const after = withRead(before, id, new Date());
      if (after === before) return;
      setList(after);
      try {
        await service.markRead(id);
      } catch {
        void refresh();
      }
    },
    [service, refresh],
  );

  const markAllRead = useCallback(async () => {
    const before = listRef.current;
    const after = withAllRead(before, new Date());
    if (after === before) return;
    setList(after);
    try {
      await service.markAllRead();
    } catch {
      void refresh();
    }
  }, [service, refresh]);

  /** Tries the load again after it failed. */
  const retry = useCallback(() => {
    setStatus('loading');
    void refresh();
  }, [refresh]);

  return { status, list, message, refresh, retry, markRead, markAllRead };
}
