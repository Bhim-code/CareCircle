import Ionicons from '@expo/vector-icons/Ionicons';
import React, { type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { radius, spacing, type Palette } from '../theme/theme';
import { useColors, useStyles } from '../providers/ThemeProvider';
import { AppText } from './AppText';
import type { IconName } from './icons';

interface CardProps {
  title: string;
  /** Colour of the slim left edge and the icon. Marks which role or state the card belongs to. */
  accent?: string;
  /** A small icon before the title, so a long page of cards is easy to scan. */
  icon?: IconName;
  children: ReactNode;
}

export function Card({ title, accent, icon, children }: CardProps) {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const edge = accent ?? colors.harbor;
  return (
    <View style={[styles.card, { borderLeftColor: edge }]}>
      <View style={styles.titleRow}>
        {icon ? <Ionicons name={icon} size={24} color={edge} accessible={false} /> : null}
        <AppText variant="heading" style={styles.title} accessibilityRole="header">
          {title}
        </AppText>
      </View>
      {children}
    </View>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  card: {
    backgroundColor: colors.paper,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderLeftWidth: 4,
    padding: spacing.lg,
    marginBottom: spacing.md,
    boxShadow: colors.lift,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  title: { flexShrink: 1 },
});
