/** How the person wants the app to look: the phone's own setting, or always light, or always dark. */
export type ThemePreference = 'system' | 'light' | 'dark';

/** The looks the app can show. */
export type ColorScheme = 'light' | 'dark';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];

/** Where the choice is kept on the device. */
export const THEME_PREFERENCE_KEY = 'carecircle.theme.preference';

export const THEME_PREFERENCE_LABELS: Record<ThemePreference, string> = {
  system: 'Match my phone',
  light: 'Light',
  dark: 'Dark',
};

/** Reads a saved choice. Anything else, including nothing, means "match my phone". */
export function parseThemePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

/** The look to show: the person's choice, or the phone's setting (light when the phone gives none). */
export function resolveScheme(preference: ThemePreference, system: string | null | undefined): ColorScheme {
  if (preference === 'light' || preference === 'dark') return preference;
  return system === 'dark' ? 'dark' : 'light';
}

function channel(hex: string, index: number): number {
  const value = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

function luminance(hex: string): number {
  return 0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2);
}

/** How different two "#RRGGBB" colours look, from 1 (the same) to 21 (black on white). Text needs at least 4.5. */
export function contrastRatio(first: string, second: string): number {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}
