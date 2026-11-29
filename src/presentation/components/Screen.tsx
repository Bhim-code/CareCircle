import React, { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type KeyboardEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { keyboardOverlap, scrollToReveal } from '../../application/keyboardSpace';
import { spacing, type Palette } from '../theme/theme';
import { useStyles } from '../providers/ThemeProvider';

interface ScreenProps {
  children: ReactNode;
  /** Drawn over the page in the bottom-right corner, such as a round Add button. */
  floating?: ReactNode;
}

/** Safe-area, keyboard-aware, scrollable page with a readable column width. */
export function Screen({ children, floating }: ScreenProps) {
  const styles = useStyles(createStyles);
  const page = useRef<View>(null);
  const scroll = useRef<ScrollView>(null);
  const scrollY = useRef(0);
  const [keyboardSpace, setKeyboardSpace] = useState(0);

  // Scroll the field being typed in so it sits just above the keyboard.
  const revealFocusedField = useCallback((keyboardTop: number) => {
    const field = TextInput.State.currentlyFocusedInput() as unknown as View | null;
    if (!field || typeof field.measureInWindow !== 'function') return;
    field.measureInWindow((_x, y, _w, height) => {
      const by = scrollToReveal(y + height, keyboardTop);
      if (by > 0) scroll.current?.scrollTo({ y: scrollY.current + by, animated: true });
    });
  }, []);

  // Android draws edge to edge, so the window does not shrink for the keyboard:
  // make room ourselves. iOS uses KeyboardAvoidingView below.
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const show = Keyboard.addListener('keyboardDidShow', (event: KeyboardEvent) => {
      const keyboardTop = event.endCoordinates.screenY;
      page.current?.measureInWindow((_x, y, _w, height) => {
        setKeyboardSpace(keyboardOverlap(y + height, keyboardTop));
        // Wait for the page to make room, then bring the field into view.
        setTimeout(() => revealFocusedField(keyboardTop), 60);
      });
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardSpace(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [revealFocusedField]);

  const body = (
    <ScrollView
      ref={scroll}
      contentContainerStyle={[styles.content, floating ? styles.roomForFloating : null]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      onScroll={(event) => {
        scrollY.current = event.nativeEvent.contentOffset.y;
      }}
      scrollEventThrottle={16}
    >
      <View style={styles.column}>{children}</View>
    </ScrollView>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      {Platform.OS === 'ios' ? (
        <KeyboardAvoidingView style={styles.flex} behavior="padding">
          {body}
        </KeyboardAvoidingView>
      ) : (
        // The page ends at the top of the keyboard, so the ScrollView itself
        // keeps a focused field in view when moving to the next one.
        <View ref={page} style={[styles.flex, { paddingBottom: keyboardSpace }]}>
          {body}
        </View>
      )}
      {floating ? <View style={styles.floating}>{floating}</View> : null}
    </SafeAreaView>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.mist },
  flex: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.lg },
  column: { width: '100%', maxWidth: 480, alignSelf: 'center' },
  // Lets the last item scroll clear of the floating button.
  roomForFloating: { paddingBottom: spacing.xxl + spacing.xl },
  floating: { position: 'absolute', right: spacing.lg, bottom: spacing.lg },
});
