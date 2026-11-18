import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { summarizeUnread, unreadLabel } from '../../application/notifications';
import { useNotificationList } from '../providers/NotificationsProvider';
import { radius, spacing, type Palette } from '../theme/theme';
import { useColors, useStyles } from '../providers/ThemeProvider';
import { AppText } from './AppText';

/** A row on the Home screen that shows how many notifications are new and opens the list. Hidden when there are none at all. */
export function NotificationsLink() {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const { status, list } = useNotificationList();
  if (status !== 'ready' || list.items.length === 0) return null;
  const hasNew = list.unread > 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${summarizeUnread(list.unread)}. Open notifications`}
      onPress={() => router.push('/notifications')}
      style={[styles.row, hasNew ? styles.rowNew : null]}
    >
      <Ionicons name={hasNew ? 'notifications' : 'notifications-outline'} size={26} color={hasNew ? colors.amber : colors.harbor} />
      <View style={styles.text}>
        <AppText variant="label">{summarizeUnread(list.unread)}</AppText>
        <AppText variant="caption" color={colors.inkSoft}>
          Tap to read them
        </AppText>
      </View>
      {hasNew ? (
        <View style={styles.badge}>
          <AppText variant="caption" color={colors.onHarbor} style={styles.badgeText}>
            {unreadLabel(list.unread)}
          </AppText>
        </View>
      ) : null}
      <Ionicons name="chevron-forward" size={22} color={colors.inkSoft} />
    </Pressable>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.paper,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  rowNew: { backgroundColor: colors.amberTint, borderColor: colors.amber },
  text: { flex: 1 },
  badge: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontWeight: '700' },
});
