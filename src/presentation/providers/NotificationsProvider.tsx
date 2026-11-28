import React, { createContext, useContext, type ReactNode } from 'react';
import type { ILiveUpdates } from '../../domain/services/ILiveUpdates';
import type { INotificationService } from '../../domain/services/INotificationService';
import { liveReloads } from '../../application/liveUpdates';
import { useLiveUpdates } from '../hooks/useLiveUpdates';
import { useNotifications } from '../hooks/useNotifications';
import { useAuth } from './AuthProvider';
import { useCareTaskList } from './CareTasksProvider';
import { useDocumentList } from './HealthRecordsProvider';
import { useMedicineList } from './MedicinesProvider';
import { useEntries } from './RecordEntriesProvider';
import { useTodaysReminders } from './RemindersProvider';

type NotificationsValue = ReturnType<typeof useNotifications>;

const NotificationsContext = createContext<NotificationsValue | null>(null);

/**
 * Loads the signed-in person's notifications once, so the Home screen's count and the
 * notifications screen agree. A new unread notification makes the app look at the account again.
 * The live line from the server loads them, and the medicines, doses, alarms, tasks and records,
 * again the moment something changes.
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
  // The other lists, so a change made elsewhere (for example a medicine added in the admin panel)
  // shows within seconds, and its alarm is set, with no refresh.
  const medicines = useMedicineList();
  const reminders = useTodaysReminders();
  const tasks = useCareTaskList();
  const entries = useEntries();
  const documents = useDocumentList();
  useLiveUpdates(live, user?.id ?? '', (topics) => {
    const reload = liveReloads(topics);
    if (reload.notifications) void refresh();
    if (reload.account) void refreshAccount();
    if (reload.doses) {
      // The medicine list reloads and then today's doses and the alarms follow it. Today's doses
      // also reload straight away, for a dose confirmed or changed without any medicine changing.
      medicines.refresh();
      reminders.refresh();
    }
    if (reload.tasks) tasks.refresh();
    if (reload.records) {
      entries.refresh();
      documents.refresh();
    }
  });
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotificationList(): NotificationsValue {
  const context = useContext(NotificationsContext);
  if (!context) throw new Error('useNotificationList must be used inside <NotificationsProvider>.');
  return context;
}
