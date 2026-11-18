import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { resolveScheme, type ColorScheme, type ThemePreference } from '../../application/themePreference';
import type { IThemeStore } from '../../domain/services/IThemeStore';
import { darkColors, lightColors, type Palette } from '../theme/theme';

interface ThemeValue {
  /** The look being shown right now. */
  scheme: ColorScheme;
  /** The colours of that look. */
  colors: Palette;
  /** What the person chose: the phone's setting, light, or dark. */
  preference: ThemePreference;
  /** Changes the choice and keeps it for next time. */
  setPreference(preference: ThemePreference): void;
}

const LIGHT: ThemeValue = { scheme: 'light', colors: lightColors, preference: 'system', setPreference: () => undefined };

const ThemeContext = createContext<ThemeValue>(LIGHT);

/**
 * Chooses the light or dark look for the whole app: the phone's setting unless the person chose
 * one, and remembers the choice. Shows nothing until the saved choice is read, so the app never
 * flashes the wrong look.
 */
export function ThemeProvider({ store, children }: { store: IThemeStore; children: ReactNode }) {
  const system = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    store
      .load()
      .then((saved) => {
        if (active) setPreferenceState(saved);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [store]);

  const setPreference = useCallback(
    (next: ThemePreference) => {
      setPreferenceState(next);
      void store.save(next).catch(() => undefined);
    },
    [store],
  );

  const value = useMemo<ThemeValue>(() => {
    const scheme = resolveScheme(preference, system);
    return { scheme, colors: scheme === 'dark' ? darkColors : lightColors, preference, setPreference };
  }, [preference, system, setPreference]);

  if (!loaded) return null;
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** The current look, the person's choice, and how to change it. */
export function useTheme(): ThemeValue {
  return useContext(ThemeContext);
}

/** The colours of the current look. */
export function useColors(): Palette {
  return useContext(ThemeContext).colors;
}

/**
 * Builds a screen's styles from the current colours. `create` must be defined once, outside the
 * component, so the styles are only rebuilt when the look changes.
 */
export function useStyles<T>(create: (colors: Palette) => T): T {
  const colors = useColors();
  return useMemo(() => create(colors), [create, colors]);
}
