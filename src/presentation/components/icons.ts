import type Ionicons from '@expo/vector-icons/Ionicons';
import type React from 'react';
import type { HealthRecordCategory } from '../../domain/entities/HealthRecord';
import type { EntryKind } from '../../domain/entities/RecordEntry';
import type { Role } from '../../domain/entities/Role';

/** The name of an icon from the Ionicons set the app already uses. */
export type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** One icon for each kind of document, so a list can be scanned without reading every line. */
export const CATEGORY_ICON: Record<HealthRecordCategory, IconName> = {
  prescription: 'medkit-outline',
  lab_report: 'flask-outline',
  imaging: 'scan-outline',
  discharge_summary: 'document-text-outline',
  other: 'folder-open-outline',
};

/** One icon for each kind of written record. */
export const KIND_ICON: Record<EntryKind, IconName> = {
  medical: 'heart-outline',
  behavioural: 'happy-outline',
  incident: 'warning-outline',
  medication: 'medical-outline',
};

/** One icon for each role. */
export const ROLE_ICON: Record<Role, IconName> = {
  patient: 'person-outline',
  caregiver: 'heart-outline',
};
