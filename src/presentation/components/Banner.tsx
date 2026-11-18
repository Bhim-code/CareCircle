import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { radius, spacing, type Palette } from '../theme/theme';
import { useColors } from '../providers/ThemeProvider';
import { AppText } from './AppText';
import type { IconName } from './icons';

type Tone = 'error' | 'info' | 'success';

const tonesFor = (colors: Palette): Record<Tone, { background: string; text: string; bar: string; icon: IconName }> => ({
  error: { background: colors.dangerTint, text: colors.danger, bar: colors.danger, icon: 'alert-circle' },
  info: { background: colors.tint, text: colors.ink, bar: colors.harbor, icon: 'information-circle' },
  success: { background: colors.successTint, text: colors.success, bar: colors.success, icon: 'checkmark-circle' },
});

interface BannerProps {
  tone: Tone;
  children: string;
}

/** A short message with a coloured edge. Errors are announced to screen readers. */
export function Banner({ tone, children }: BannerProps) {
  const palette = tonesFor(useColors())[tone];
  return (
    <View
      accessibilityRole={tone === 'error' ? 'alert' : undefined}
      accessibilityLiveRegion={tone === 'error' ? 'assertive' : 'polite'}
      style={[styles.banner, { backgroundColor: palette.background, borderLeftColor: palette.bar }]}
    >
      <Ionicons name={palette.icon} size={24} color={palette.bar} accessible={false} />
      <AppText variant="label" color={palette.text} style={styles.text}>
        {children}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderLeftWidth: 5,
    borderRadius: radius.field,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  text: { flex: 1 },
});
