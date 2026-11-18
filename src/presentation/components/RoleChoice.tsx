import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { SignUpChoice } from '../../application/signUpChoice';
import { radius, spacing, roleAccentFor, type Palette } from '../theme/theme';
import { useColors } from '../providers/ThemeProvider';
import { AppText } from './AppText';

interface Option {
  role: SignUpChoice;
  title: string;
  description: string;
}

const OPTIONS: Option[] = [
  { role: 'patient', title: 'I take medication', description: 'Get reminders and let family know if you miss one.' },
  { role: 'caregiver', title: 'I look after someone', description: 'Get an alert when a reminder goes unanswered.' },
  {
    role: 'family',
    title: 'I care for a family member',
    description: 'Start a family group. You add your relative and link their caregivers.',
  },
];

/** The family choice looks like the caregiver one: both are for people who look after someone. */
const accentsFor = (colors: Palette): Record<SignUpChoice, { foreground: string; background: string }> => {
  const accents = roleAccentFor(colors);
  return { ...accents, family: accents.caregiver };
};

interface RoleChoiceProps {
  value: SignUpChoice | '';
  onChange: (choice: SignUpChoice) => void;
  error?: string;
}

/** Three large radio cards. The choice is the first thing asked at sign-up. */
export function RoleChoice({ value, onChange, error }: RoleChoiceProps) {
  const colors = useColors();
  return (
    <View style={styles.wrapper} accessibilityRole="radiogroup">
      <AppText variant="label" style={styles.legend}>
        How will you use CareCircle?
      </AppText>
      {OPTIONS.map((option) => {
        const selected = value === option.role;
        const accent = accentsFor(colors)[option.role];
        return (
          <Pressable
            key={option.role}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`${option.title}. ${option.description}`}
            onPress={() => onChange(option.role)}
            style={[
              styles.option,
              {
                borderColor: selected ? accent.foreground : colors.line,
                borderWidth: selected ? 2 : 1,
                backgroundColor: selected ? accent.background : colors.paper,
              },
            ]}
          >
            <AppText variant="label" color={selected ? accent.foreground : colors.ink}>
              {option.title}
            </AppText>
            <AppText variant="caption" color={colors.inkSoft}>
              {option.description}
            </AppText>
          </Pressable>
        );
      })}
      {error ? (
        <AppText variant="caption" color={colors.danger} accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { marginBottom: spacing.md },
  legend: { marginBottom: spacing.sm },
  option: {
    borderRadius: radius.field,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: spacing.xs,
    minHeight: 72,
    justifyContent: 'center',
  },
});
