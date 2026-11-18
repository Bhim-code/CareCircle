import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { radius, spacing, type Palette } from '../theme/theme';
import { useColors, useStyles } from '../providers/ThemeProvider';
import { AppText } from './AppText';
import type { IconName } from './icons';

interface ShortcutTileProps {
  label: string;
  icon: IconName;
  /** Background of the icon bubble. */
  tint: string;
  /** Colour of the icon. */
  color: string;
  onPress: () => void;
}

/**
 * A tile of the Home screen's grid: a card with an icon bubble and the label under it.
 * Two tiles sit side by side; a last odd one stretches across the row.
 */
export function ShortcutTile({ label, icon, tint, color, onPress }: ShortcutTileProps) {
  const styles = useStyles(createStyles);
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, pressed && { backgroundColor: colors.tint }]}
    >
      <View style={[styles.bubble, { backgroundColor: tint }]}>
        <Ionicons name={icon} size={28} color={color} />
      </View>
      <View style={styles.footer}>
        <AppText variant="label" style={styles.label}>
          {label}
        </AppText>
        <Ionicons name="chevron-forward" size={18} color={colors.inkSoft} accessible={false} />
      </View>
    </Pressable>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 124,
    justifyContent: 'space-between',
    backgroundColor: colors.paper,
    borderRadius: radius.tile,
    borderWidth: 1,
    borderColor: colors.hairline,
    padding: spacing.md,
    boxShadow: colors.lift,
  },
  bubble: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  footer: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.md },
  label: { flex: 1 },
});
