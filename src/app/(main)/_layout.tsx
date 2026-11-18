import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import React, { useState } from 'react';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  createAlarmScheduler,
  createCareTaskService,
  createHealthRecordService,
  createMedicineService,
  createLiveUpdates,
  createNotificationService,
  createPreferencesStore,
  createPreferencesSync,
  createProfileService,
  createRecordEntryService,
  createReminderService,
} from '@/container';
import { sectionsFor } from '@/application/navigation';
import { useAuth } from '@/presentation/providers/AuthProvider';
import { AlarmProvider } from '@/presentation/providers/AlarmProvider';
import { HealthRecordsProvider } from '@/presentation/providers/HealthRecordsProvider';
import { CareTasksProvider } from '@/presentation/providers/CareTasksProvider';
import { MedicinesProvider } from '@/presentation/providers/MedicinesProvider';
import { NotificationsProvider } from '@/presentation/providers/NotificationsProvider';
import { useTimeZoneSync } from '@/presentation/hooks/useTimeZoneSync';
import { PushRegistration } from '@/presentation/components/PushRegistration';
import { PreferencesProvider } from '@/presentation/providers/PreferencesProvider';
import { RecordEntriesProvider } from '@/presentation/providers/RecordEntriesProvider';
import { RemindersProvider } from '@/presentation/providers/RemindersProvider';
import { useColors } from '@/presentation/providers/ThemeProvider';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** The title and icon for one tab. The icon is filled in when its tab is selected. */
function tabOptions(title: string, icon: IconName, selectedIcon: IconName, spokenName = title) {
  return {
    title,
    tabBarAccessibilityLabel: spokenName,
    tabBarIcon: ({ color, focused }: { color: ColorValue; focused: boolean }) => (
      <Ionicons name={focused ? selectedIcon : icon} size={26} color={color} />
    ),
  };
}

export default function MainLayout() {
  const colors = useColors();
  // Settings belong to the signed-in person, so they are only loaded in this part of the app.
  const [preferencesStore] = useState(createPreferencesStore);
  const [preferencesSync] = useState(createPreferencesSync);
  const [reminderService] = useState(createReminderService);
  const [medicineService] = useState(createMedicineService);
  const [alarmScheduler] = useState(createAlarmScheduler);
  const [entryService] = useState(createRecordEntryService);
  const [careTaskService] = useState(createCareTaskService);
  const [healthRecordService] = useState(createHealthRecordService);
  const [notificationService] = useState(createNotificationService);
  const [liveUpdates] = useState(createLiveUpdates);
  // A tab appears only when the person may use something in it (see application/navigation).
  // Permissions are checked again in the background, so a tab appears or goes without a new sign-in.
  const { user, policy } = useAuth();
  const sections = sectionsFor(user, policy);
  // The server learns the phone's time zone when it differs from the one it holds.
  const [profileService] = useState(createProfileService);
  useTimeZoneSync(profileService, user);
  const insets = useSafeAreaInsets();

  return (
    <PreferencesProvider store={preferencesStore} sync={preferencesSync}>
      <MedicinesProvider service={medicineService}>
      <RemindersProvider service={reminderService}>
      <AlarmProvider scheduler={alarmScheduler} reminderService={reminderService}>
      <RecordEntriesProvider service={entryService}>
      <CareTasksProvider service={careTaskService}>
      <HealthRecordsProvider service={healthRecordService}>
      <NotificationsProvider service={notificationService} live={liveUpdates}>
      <PushRegistration />
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.harbor,
          tabBarInactiveTintColor: colors.inkSoft,
          // The selected tab gets a tinted background, a filled icon and bold text.
          tabBarActiveBackgroundColor: colors.tint,
          tabBarLabelStyle: { fontSize: 13, fontWeight: '600' },
          // The height includes the space under the bar on phones with a home indicator.
          tabBarStyle: {
            height: 72 + insets.bottom,
            backgroundColor: colors.paper,
            borderTopColor: colors.line,
          },
          sceneStyle: { backgroundColor: colors.mist },
        }}
      >
        <Tabs.Screen name="index" options={tabOptions('Home', 'home-outline', 'home')} />
        <Tabs.Screen
          name="medications"
          options={sections.medications ? tabOptions('Medications', 'medkit-outline', 'medkit') : { href: null }}
        />
        <Tabs.Screen
          name="tasks"
          options={sections.tasks ? tabOptions('Tasks', 'checkbox-outline', 'checkbox', 'Today\'s tasks') : { href: null }}
        />
        <Tabs.Screen
          name="records"
          options={sections.records ? tabOptions('Records', 'document-text-outline', 'document-text', 'Health Records') : { href: null }}
        />
        {/* Care links open from the Profile screen, not from the tab bar. */}
        <Tabs.Screen name="care-links" options={{ href: null }} />
        <Tabs.Screen name="access-log" options={{ href: null }} />
        <Tabs.Screen name="notifications" options={{ href: null }} />
        <Tabs.Screen name="signature" options={{ href: null }} />
        <Tabs.Screen name="shift-notes" options={{ href: null }} />
        {/* The alarm screen is opened by an alarm, not from the tab bar. */}
        <Tabs.Screen name="alarm" options={{ href: null, tabBarStyle: { display: 'none' } }} />
        <Tabs.Screen name="profile" options={tabOptions('Profile', 'person-outline', 'person')} />
      </Tabs>
      </NotificationsProvider>
      </HealthRecordsProvider>
      </CareTasksProvider>
      </RecordEntriesProvider>
      </AlarmProvider>
      </RemindersProvider>
      </MedicinesProvider>
    </PreferencesProvider>
  );
}
