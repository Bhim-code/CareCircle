import React, { type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { spacing, type Palette } from '../theme/theme';
import { useStyles } from '../providers/ThemeProvider';

interface ScreenProps {
  children: ReactNode;
}

/** Safe-area, keyboard-aware, scrollable page with a readable column width. */
export function Screen({ children }: ScreenProps) {
  const styles = useStyles(createStyles);
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.column}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.mist },
  flex: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.lg },
  column: { width: '100%', maxWidth: 480, alignSelf: 'center' },
});
