import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { Role } from '../../domain/entities/Role';
import { radius, spacing, roleAccentFor } from '../theme/theme';
import { useColors } from '../providers/ThemeProvider';
import { AppText } from './AppText';
import { ROLE_ICON } from './icons';

interface RoleBadgeProps {
  role: Role;
  label: string;
}

export function RoleBadge({ role, label }: RoleBadgeProps) {
  const colors = useColors();
  const accent = roleAccentFor(colors)[role];
  return (
    <View style={[styles.badge, { backgroundColor: accent.background }]}>
      <Ionicons name={ROLE_ICON[role]} size={18} color={accent.foreground} accessible={false} />
      <AppText variant="label" color={accent.foreground}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
});
