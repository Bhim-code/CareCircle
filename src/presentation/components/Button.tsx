import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { radius, spacing, touchTarget, typography, type Palette } from '../theme/theme';
import { useColors } from '../providers/ThemeProvider';
import { AppText } from './AppText';
import type { IconName } from './icons';
import { LoadingDots } from './LoadingDots';

type Variant = 'primary' | 'secondary' | 'danger';

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: Variant;
  /** An icon before the label. The label still says everything; the icon only helps recognition. */
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
}

const paletteFor = (
  colors: Palette,
): Record<Variant, { background: string; pressed: string; text: string; border: string }> => ({
  primary: {
    background: colors.harbor,
    pressed: colors.harborPressed,
    text: colors.onHarbor,
    border: colors.harbor,
  },
  secondary: {
    background: colors.paper,
    pressed: colors.tint,
    text: colors.harbor,
    border: colors.harbor,
  },
  danger: {
    background: colors.paper,
    pressed: colors.dangerTint,
    text: colors.danger,
    border: colors.danger,
  },
});

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  loading = false,
  disabled = false,
}: ButtonProps) {
  const colors = useColors();
  const colorsFor = paletteFor(colors)[variant];
  const inactive = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor: pressed ? colorsFor.pressed : colorsFor.background,
          borderColor: colorsFor.border,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <View style={styles.content}>
        {loading ? (
          <LoadingDots size={8} color={colorsFor.text} announce={false} />
        ) : (
          <View style={styles.labelRow}>
            {icon ? <Ionicons name={icon} size={22} color={colorsFor.text} accessible={false} /> : null}
            <AppText style={typography.label} color={colorsFor.text}>
              {label}
            </AppText>
          </View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: touchTarget,
    borderRadius: radius.button,
    borderWidth: 2,
    paddingHorizontal: spacing.lg,
    justifyContent: 'center',
  },
  content: { alignItems: 'center', justifyContent: 'center' },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
