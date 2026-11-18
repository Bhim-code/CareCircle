import React, { type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { radius, spacing, type Palette } from '../theme/theme';
import { useColors, useStyles } from '../providers/ThemeProvider';
import { AppText } from './AppText';

interface CardProps {
  title: string;
  /** Colour of the left edge. Marks which role or state the card belongs to. */
  accent?: string;
  children: ReactNode;
}

export function Card({ title, accent, children }: CardProps) {
  const colors = useColors();
  const styles = useStyles(createStyles);
  return (
    <View style={[styles.card, { borderLeftColor: accent ?? colors.harbor }]}>
      <AppText variant="heading" style={styles.title}>
        {title}
      </AppText>
      {children}
    </View>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  card: {
    backgroundColor: colors.paper,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderLeftWidth: 6,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  title: { marginBottom: spacing.sm },
});
