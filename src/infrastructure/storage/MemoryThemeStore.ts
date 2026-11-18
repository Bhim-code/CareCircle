import type { ThemePreference } from '../../application/themePreference';
import type { IThemeStore } from '../../domain/services/IThemeStore';

/** Keeps the choice in memory only. Used by tests. */
export class MemoryThemeStore implements IThemeStore {
  constructor(private saved: ThemePreference = 'system') {}

  async load(): Promise<ThemePreference> {
    return this.saved;
  }

  async save(preference: ThemePreference): Promise<void> {
    this.saved = preference;
  }
}
