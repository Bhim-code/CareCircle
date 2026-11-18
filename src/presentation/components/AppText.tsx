import React from 'react';
import { Text, type TextProps } from 'react-native';
import { typography, type TextVariant } from '../theme/theme';
import { useTextScale } from '../providers/PreferencesProvider';
import { useColors } from '../providers/ThemeProvider';

interface AppTextProps extends TextProps {
  variant?: TextVariant;
  color?: string;
}

export function AppText({ variant = 'body', color, style, ...rest }: AppTextProps) {
  const colors = useColors();
  const scale = useTextScale();
  const base = typography[variant];
  const sized =
    scale === 1
      ? base
      : {
          ...base,
          fontSize: (base.fontSize ?? 16) * scale,
          lineHeight: base.lineHeight ? base.lineHeight * scale : undefined,
        };
  return <Text {...rest} style={[sized, { color: color ?? colors.ink }, style]} />;
}
