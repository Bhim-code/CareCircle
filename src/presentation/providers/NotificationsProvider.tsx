import React, { createContext, useContext, type ReactNode } from 'react';
import type { INotificationService } from '../../domain/services/INotificationService';
import { useNotifications } from '../hooks/useNotifications';
import { useAuth } from './AuthProvider';

type NotificationsValue = ReturnType<typeof useNotifications>;

const NotificationsContext = createContext<NotificationsValue | null>(null);

/**
 * Loads the signed-in person's notifications once, so the Home screen's count and the
 * notifications screen agree. A new unread notification makes the app look at the account again.
 */
export function NotificationsProvider({ service, children }: { service: INotificationService; children: ReactNode }) {
  const { user, refreshAccount } = useAuth();
  const value = useNotifications(service, user?.id ?? '', () => void refreshAccount());
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotificationList(): NotificationsValue {
  const context = useContext(NotificationsContext);
  if (!context) throw new Error('useNotificationList must be used inside <NotificationsProvider>.');
  return context;
}
