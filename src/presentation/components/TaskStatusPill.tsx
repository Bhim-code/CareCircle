import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { TASK_STATUS_LABEL } from '../../application/careTasks';
import type { TaskStatus } from '../../domain/entities/CareTask';
import { radius, spacing, type Palette } from '../theme/theme';
import { useColors } from '../providers/ThemeProvider';
import { AppText } from './AppText';
import type { IconName } from './icons';

// The word is always shown, so the meaning never depends on colour alone.
const lookFor = (colors: Palette): Record<TaskStatus, { background: string; text: string; icon: IconName }> => ({
  upcoming: { background: colors.tint, text: colors.harbor, icon: 'time-outline' },
  due: { background: colors.amberTint, text: colors.amber, icon: 'alarm-outline' },
  done: { background: colors.successTint, text: colors.success, icon: 'checkmark-circle-outline' },
  late: { background: colors.successTint, text: colors.success, icon: 'checkmark-done-outline' },
  skipped: { background: colors.tint, text: colors.inkSoft, icon: 'play-skip-forward-outline' },
  missed: { background: colors.dangerTint, text: colors.danger, icon: 'close-circle-outline' },
});

/** A small coloured label such as "Due now" or "Missed" for a care task. */
export function TaskStatusPill({ status }: { status: TaskStatus }) {
  const look = lookFor(useColors())[status];
  return (
    <View style={[styles.pill, { backgroundColor: look.background }]}>
      <Ionicons name={look.icon} size={16} color={look.text} accessible={false} />
      <AppText variant="caption" color={look.text} style={styles.text}>
        {TASK_STATUS_LABEL[status]}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: radius.pill, paddingHorizontal: spacing.sm + 2, paddingVertical: spacing.xs },
  text: { fontWeight: '700' },
});
