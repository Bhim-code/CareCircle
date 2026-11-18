import type { ThemePreference } from '../../application/themePreference';

/**
 * Keeps the person's light or dark choice on this device. Implementations: AsyncThemeStore
 * (device) and MemoryThemeStore (tests).
 */
export interface IThemeStore {
  /** The saved choice, or "system" when nothing is saved or the data is unreadable. */
  load(): Promise<ThemePreference>;
  save(preference: ThemePreference): Promise<void>;
}
