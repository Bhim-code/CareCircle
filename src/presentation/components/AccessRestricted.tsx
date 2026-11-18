import React from 'react';
import { StyleSheet, View } from 'react-native';
import { radius, spacing, type Palette } from '../theme/theme';
import { useColors, useStyles } from '../providers/ThemeProvider';
import { AppText } from './AppText';

interface AccessRestrictedProps {
  /** The signed-in person's role, in words, e.g. "Caregiver". */
  yourRole: string;
}

export function AccessRestricted({ yourRole }: AccessRestrictedProps) {
  const colors = useColors();
  const styles = useStyles(createStyles);
  return (
    <View style={styles.box} accessibilityRole="alert">
      <AppText variant="heading">Access restricted</AppText>
      <AppText color={colors.inkSoft}>
        Your account does not have permission to use this part of CareCircle. If you think that is a
        mistake, ask your supervisor.
      </AppText>
      <AppText variant="caption" color={colors.inkSoft}>
        Your account type: {yourRole}
      </AppText>
    </View>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  box: {
    backgroundColor: colors.paper,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.lg,
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
});
