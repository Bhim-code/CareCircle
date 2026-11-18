import { router } from 'expo-router';
import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { timeLabel } from '@/application/accessLog';
import { groupNotificationsByDay, summarizeUnread } from '@/application/notifications';
import { AppText } from '@/presentation/components/AppText';
import { Banner } from '@/presentation/components/Banner';
import { Button } from '@/presentation/components/Button';
import { InlineLoading } from '@/presentation/components/InlineLoading';
import { Screen } from '@/presentation/components/Screen';
import { TextLink } from '@/presentation/components/TextLink';
import { useAuth } from '@/presentation/providers/AuthProvider';
import { useNotificationList } from '@/presentation/providers/NotificationsProvider';
import { radius, spacing, type Palette } from '@/presentation/theme/theme';
import { useColors, useStyles } from '@/presentation/providers/ThemeProvider';

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

/** The person's notifications, newest first. Opening one marks it as read. */
export default function NotificationsScreen() {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const { user } = useAuth();
  const { status, list, message, retry, markRead, markAllRead } = useNotificationList();
  const days = useMemo(() => groupNotificationsByDay(list.items, new Date()), [list.items]);

  if (!user) return null;

  return (
    <Screen>
      <View style={styles.back}>
        <TextLink label="‹ Back" onPress={goBack} />
      </View>
      <AppText variant="title" style={styles.title}>
        Notifications
      </AppText>
      <AppText color={colors.inkSoft} style={styles.intro}>
        {status === 'ready' ? summarizeUnread(list.unread) : 'Messages about your account, such as a change to what you may do.'}
      </AppText>

      {status === 'loading' ? <InlineLoading label="Loading…" /> : null}

      {status === 'error' ? (
        <>
          <Banner tone="error">{message}</Banner>
          <Button label="Try again" variant="secondary" onPress={retry} />
        </>
      ) : null}

      {status === 'ready' && list.unread > 0 ? (
        <View style={styles.markAll}>
          <Button label="Mark all as read" variant="secondary" onPress={() => void markAllRead()} />
        </View>
      ) : null}

      {status === 'ready' && days.length === 0 ? <AppText color={colors.inkSoft}>You have no notifications.</AppText> : null}

      {status === 'ready'
        ? days.map((day) => (
            <View key={day.label}>
              <AppText variant="heading" style={styles.sectionTitle}>
                {day.label}
              </AppText>
              {day.items.map((item) => {
                const unread = item.readAt === null;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${unread ? 'Unread. ' : ''}${item.title}. ${item.body}`}
                    accessibilityHint={unread ? 'Marks it as read' : undefined}
                    onPress={() => void markRead(item.id)}
                    style={[styles.row, unread ? styles.rowUnread : null]}
                  >
                    <View style={styles.rowHead}>
                      {unread ? <View style={styles.dot} /> : null}
                      <AppText variant="heading" style={styles.rowTitle}>
                        {item.title}
                      </AppText>
                    </View>
                    <AppText>{item.body}</AppText>
                    <AppText variant="caption" color={colors.inkSoft}>
                      {timeLabel(item.createdAt)}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          ))
        : null}
    </Screen>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  back: { alignItems: 'flex-start' },
  title: { marginTop: spacing.sm, marginBottom: spacing.xs },
  intro: { marginBottom: spacing.md },
  markAll: { marginBottom: spacing.sm },
  sectionTitle: { marginTop: spacing.lg, marginBottom: spacing.sm },
  row: {
    backgroundColor: colors.paper,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    boxShadow: colors.lift,
    padding: spacing.lg,
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  rowUnread: { borderColor: colors.amber, backgroundColor: colors.amberTint },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowTitle: { flex: 1 },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.amber },
});
