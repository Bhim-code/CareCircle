import React, { createContext, useContext, type ReactNode } from 'react';
import type { ILiveUpdates } from '../../domain/services/ILiveUpdates';
import type { INotificationService } from '../../domain/services/INotificationService';
import { touchesAccount, touchesNotifications } from '../../application/liveUpdates';
import { useLiveUpdates } from '../hooks/useLiveUpdates';
import { useNotifications } from '../hooks/useNotifications';
import { useAuth } from './AuthProvider';

type NotificationsValue = ReturnType<typeof useNotifications>;

const NotificationsContext = createContext<NotificationsValue | null>(null);

/**
 * Loads the signed-in person's notifications once, so the Home screen's count and the
 * notifications screen agree. A new unread notification makes the app look at the account again.
 * The live line from the server loads them again the moment something changes.
 */
export function NotificationsProvider({
  service,
  live,
  children,
}: {
  service: INotificationService;
  live: ILiveUpdates;
  children: ReactNode;
}) {
  const { user, refreshAccount } = useAuth();
  const value = useNotifications(service, user?.id ?? '', () => void refreshAccount());
  const { refresh } = value;
  useLiveUpdates(live, user?.id ?? '', (topics) => {
    if (touchesNotifications(topics)) void refresh();
    if (touchesAccount(topics)) void refreshAccount();
  });
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotificationList(): NotificationsValue {
  const context = useContext(NotificationsContext);
  if (!context) throw new Error('useNotificationList must be used inside <NotificationsProvider>.');
  return context;
}
