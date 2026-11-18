import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  THEME_PREFERENCES,
  THEME_PREFERENCE_KEY,
  THEME_PREFERENCE_LABELS,
  contrastRatio,
  parseThemePreference,
  resolveScheme,
} from '../src/application/themePreference';
import { MemoryThemeStore } from '../src/infrastructure/storage/MemoryThemeStore';
import { darkColors, lightColors, roleAccentFor, type Palette } from '../src/presentation/theme/theme';

describe('parseThemePreference', () => {
  it('keeps the three known choices', () => {
    for (const choice of THEME_PREFERENCES) assert.equal(parseThemePreference(choice), choice);
  });
  it('treats anything else as "match my phone"', () => {
    assert.equal(parseThemePreference(null), 'system');
    assert.equal(parseThemePreference(undefined), 'system');
    assert.equal(parseThemePreference('purple'), 'system');
    assert.equal(parseThemePreference(3), 'system');
  });
  it('has a label for each choice and a key to keep it under', () => {
    for (const choice of THEME_PREFERENCES) assert.ok(THEME_PREFERENCE_LABELS[choice].length > 0);
    assert.match(THEME_PREFERENCE_KEY, /^carecircle\./);
  });
});

describe('resolveScheme', () => {
  it('follows the phone when the person has not chosen', () => {
    assert.equal(resolveScheme('system', 'dark'), 'dark');
    assert.equal(resolveScheme('system', 'light'), 'light');
  });
  it('uses light when the phone gives no answer', () => {
    assert.equal(resolveScheme('system', null), 'light');
    assert.equal(resolveScheme('system', undefined), 'light');
    assert.equal(resolveScheme('system', 'unspecified'), 'light');
  });
  it('ignores the phone once the person chose', () => {
    assert.equal(resolveScheme('light', 'dark'), 'light');
    assert.equal(resolveScheme('dark', 'light'), 'dark');
    assert.equal(resolveScheme('dark', null), 'dark');
  });
});

describe('MemoryThemeStore', () => {
  it('starts on "match my phone" and remembers a change', async () => {
    const store = new MemoryThemeStore();
    assert.equal(await store.load(), 'system');
    await store.save('dark');
    assert.equal(await store.load(), 'dark');
  });
});

describe('contrastRatio', () => {
  it('is 21 for black on white and 1 for the same colour', () => {
    assert.ok(Math.abs(contrastRatio('#000000', '#FFFFFF') - 21) < 0.01);
    assert.equal(contrastRatio('#336699', '#336699'), 1);
  });
  it('does not depend on the order', () => {
    assert.equal(contrastRatio('#14232B', '#EEF4F6'), contrastRatio('#EEF4F6', '#14232B'));
  });
});

const TEXT_PAIRS: ReadonlyArray<readonly [keyof Palette, keyof Palette]> = [
  ['ink', 'mist'],
  ['ink', 'paper'],
  ['ink', 'tint'],
  ['ink', 'amberTint'],
  ['ink', 'dangerTint'],
  ['ink', 'successTint'],
  ['inkSoft', 'mist'],
  ['inkSoft', 'paper'],
  ['inkSoft', 'tint'],
  ['harbor', 'mist'],
  ['harbor', 'paper'],
  ['harbor', 'tint'],
  ['onHarbor', 'harbor'],
  ['amber', 'amberTint'],
  ['amber', 'paper'],
  ['amber', 'mist'],
  ['danger', 'dangerTint'],
  ['danger', 'paper'],
  ['danger', 'mist'],
  ['success', 'successTint'],
  ['success', 'paper'],
  ['success', 'mist'],
];

describe('the light and dark palettes', () => {
  for (const [name, palette] of [['light', lightColors], ['dark', darkColors]] as const) {
    it(`${name}: every text and background pair reads at 4.5 to 1 or better`, () => {
      for (const [text, background] of TEXT_PAIRS) {
        const ratio = contrastRatio(palette[text], palette[background]);
        assert.ok(ratio >= 4.5, `${name}: ${text} on ${background} is only ${ratio.toFixed(2)}`);
      }
    });
    it(`${name}: every colour is a "#RRGGBB" value`, () => {
      for (const [key, value] of Object.entries(palette)) {
        if (key === 'lift') continue; // a shadow, not a colour
        assert.match(value, /^#[0-9A-Fa-f]{6}$/, key);
      }
    });
  }
  it('has the same colour names in both looks', () => {
    assert.deepEqual(Object.keys(darkColors).sort(), Object.keys(lightColors).sort());
  });
  it('is really dark: the page is darker than the cards text', () => {
    assert.ok(contrastRatio(darkColors.mist, '#000000') < contrastRatio(lightColors.mist, '#000000'));
    assert.ok(contrastRatio(darkColors.ink, darkColors.mist) > 7);
  });
  it('gives each role its accent in either look', () => {
    assert.equal(roleAccentFor(darkColors).patient.foreground, darkColors.harbor);
    assert.equal(roleAccentFor(lightColors).caregiver.background, lightColors.amberTint);
  });
});
