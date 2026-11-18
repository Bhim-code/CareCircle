import AsyncStorage from '@react-native-async-storage/async-storage';
import { THEME_PREFERENCE_KEY, parseThemePreference, type ThemePreference } from '../../application/themePreference';
import type { IThemeStore } from '../../domain/services/IThemeStore';

/** Keeps the light or dark choice on this device (in the browser, on web). */
export class AsyncThemeStore implements IThemeStore {
  async load(): Promise<ThemePreference> {
    try {
      return parseThemePreference(await AsyncStorage.getItem(THEME_PREFERENCE_KEY));
    } catch {
      return 'system';
    }
  }

  save(preference: ThemePreference): Promise<void> {
    return AsyncStorage.setItem(THEME_PREFERENCE_KEY, preference);
  }
}
