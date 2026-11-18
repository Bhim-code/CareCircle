import type { TextStyle } from 'react-native';
import type { Role } from '../../domain/entities/Role';

/**
 * Design tokens. Built for people who may be older or reading in poor light:
 * 18px body text, high contrast, and 56px touch targets.
 *
 * Palette: harbour blue as the one strong colour, cool off-white surfaces,
 * and amber reserved for the caregiver role and for attention states. A dark look
 * keeps the same jobs with deep surfaces and brighter accents.
 */

/** Every colour the app uses, by job. The same names have different values in the light and dark looks. */
export interface Palette {
  /** Main text. */
  ink: string;
  /** Quieter text: hints, captions, secondary lines. */
  inkSoft: string;
  /** The one strong colour: links, icons, the main button. */
  harbor: string;
  /** The main button while it is pressed. */
  harborPressed: string;
  /** Text and icons placed on top of `harbor`. */
  onHarbor: string;
  /** The page behind everything. */
  mist: string;
  /** Cards and fields, which sit on the page. */
  paper: string;
  /** Thin borders and dividers. */
  line: string;
  /** A pale wash of `harbor`: selected rows, info boxes. */
  tint: string;
  amber: string;
  amberTint: string;
  danger: string;
  dangerTint: string;
  success: string;
  successTint: string;
  /** Always white, for text over a photo or a dark overlay. */
  white: string;
  /**
   * Depth, one system for the whole app. The light look lifts cards with a soft shadow; the dark look
   * cannot show shadows on dark surfaces, so it separates them with a thin border instead.
   */
  lift: string;
  /** The hairline around a card, tile or field that sits on the page. */
  hairline: string;
}

/** The light look. */
export const lightColors: Palette = {
  ink: '#14232B',
  inkSoft: '#4A6270',
  harbor: '#1F5F7A',
  harborPressed: '#17495E',
  onHarbor: '#FFFFFF',
  mist: '#EEF4F6',
  paper: '#FFFFFF',
  line: '#C5D5DC',
  tint: '#DCEBF1',
  amber: '#8A4B00',
  amberTint: '#FFF1D6',
  danger: '#B3261E',
  dangerTint: '#FCE8E6',
  success: '#1E7B4F',
  successTint: '#E3F4EA',
  white: '#FFFFFF',
  lift: '0px 1px 2px rgba(20, 35, 43, 0.05), 0px 8px 20px rgba(20, 35, 43, 0.07)',
  hairline: '#DFE9ED',
};

/** The dark look: deep blue-grey surfaces with light text, and brighter accents so they still read on dark. */
export const darkColors: Palette = {
  ink: '#E8F0F3',
  inkSoft: '#A6BBC6',
  harbor: '#6BB6D6',
  harborPressed: '#8CC9E4',
  onHarbor: '#08222D',
  mist: '#0F1A20',
  paper: '#17252D',
  line: '#35505E',
  tint: '#1F3A47',
  amber: '#F2B15C',
  amberTint: '#3A2A12',
  danger: '#FF8A80',
  dangerTint: '#3F1E1C',
  success: '#6FD3A0',
  successTint: '#14301F',
  white: '#FFFFFF',
  lift: '0px 0px 0px rgba(0, 0, 0, 0)',
  hairline: '#2A404C',
};

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 } as const;

/** Different corner radii for different jobs, not one radius everywhere. */
export const radius = { field: 10, button: 14, card: 20, tile: 24, pill: 999 } as const;

export const touchTarget = 56;

export type TextVariant = 'title' | 'heading' | 'body' | 'label' | 'caption';

export const typography: Record<TextVariant, TextStyle> = {
  title: { fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -0.4 },
  heading: { fontSize: 22, lineHeight: 28, fontWeight: '600' },
  body: { fontSize: 18, lineHeight: 26, fontWeight: '400' },
  label: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  caption: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
};

/** The colours that mark each role, in the given look. */
export function roleAccentFor(colors: Palette): Record<Role, { foreground: string; background: string }> {
  return {
    patient: { foreground: colors.harbor, background: colors.tint },
    caregiver: { foreground: colors.amber, background: colors.amberTint },
  };
}
