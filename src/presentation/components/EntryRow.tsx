import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { KIND_LABEL } from '../../application/recordEntries';
import { clockTime } from '../../application/recordsView';
import type { RecordEntry } from '../../domain/entities/RecordEntry';
import { radius, spacing, touchTarget, type Palette } from '../theme/theme';
import { useColors, useStyles } from '../providers/ThemeProvider';
import { AppText } from './AppText';
import { EntryCard, kindAccentFor } from './EntryCard';
import { KIND_ICON } from './icons';

interface EntryRowProps {
  entry: RecordEntry;
  /** Shows the Edit button once the row is open. */
  onEdit?: () => void;
}

/**
 * One written record as a short row: a coloured type icon, the title, and the time and
 * author. Incidents carry a tag. Tapping opens the full record in place.
 */
export function EntryRow({ entry, onEdit }: EntryRowProps) {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const [open, setOpen] = useState(false);
  const look = kindAccentFor(colors)[entry.kind];
  const kind = KIND_LABEL[entry.kind].replace(' record', '');

  if (open) {
    return (
      <View>
        <EntryCard entry={entry} onEdit={onEdit} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close this record"
          onPress={() => setOpen(false)}
          style={styles.less}
        >
          <Ionicons name="chevron-up" size={18} color={colors.harbor} accessible={false} />
          <AppText variant="label" color={colors.harbor}>
            Show less
          </AppText>
        </Pressable>
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${kind}: ${entry.title}, ${clockTime(entry.occurredAt)}, by ${entry.recordedBy.name}. Opens the record.`}
      onPress={() => setOpen(true)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={[styles.icon, { backgroundColor: look.tint }]}>
        <Ionicons name={KIND_ICON[entry.kind]} size={20} color={look.text} accessible={false} />
      </View>
      <View style={styles.text}>
        <View style={styles.titleLine}>
          <AppText variant="label" numberOfLines={1} style={styles.title}>
            {entry.title}
          </AppText>
          {entry.kind === 'incident' ? (
            <View style={[styles.tag, { backgroundColor: look.tint }]}>
              <AppText variant="caption" color={look.text} style={styles.tagText}>
                Incident
              </AppText>
            </View>
          ) : null}
        </View>
        <AppText variant="caption" color={colors.inkSoft} numberOfLines={1}>
          {entry.kind === 'incident' ? '' : `${kind} · `}
          {clockTime(entry.occurredAt)} · {entry.recordedBy.name}
        </AppText>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.inkSoft} accessible={false} />
    </Pressable>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  row: {
    minHeight: touchTarget + 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.paper,
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: colors.hairline,
    marginBottom: spacing.sm,
  },
  pressed: { backgroundColor: colors.tint },
  icon: { width: 40, height: 40, borderRadius: radius.field, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { flexShrink: 1 },
  tag: { borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 1 },
  tagText: { fontWeight: '700' },
  less: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    minHeight: 44,
    marginTop: -spacing.sm,
    marginBottom: spacing.md,
  },
});
