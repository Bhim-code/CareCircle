import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { spacing } from '../theme/theme';
import { useColors } from '../providers/ThemeProvider';
import { AppText } from './AppText';
import type { IconName } from './icons';

interface IconLineProps {
  icon: IconName;
  children: string;
  /** Colour of the text and the icon. Defaults to the quiet text colour. */
  color?: string;
}

/** One line of text with a small icon in front, for facts such as a time, a date or an email. */
export function IconLine({ icon, children, color }: IconLineProps) {
  const colors = useColors();
  const tone = color ?? colors.inkSoft;
  return (
    <View style={styles.row}>
      <Ionicons name={icon} size={20} color={tone} accessible={false} />
      <AppText color={tone} style={styles.text}>
        {children}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  text: { flex: 1 },
});
