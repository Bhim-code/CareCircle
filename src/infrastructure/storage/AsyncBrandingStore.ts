import AsyncStorage from '@react-native-async-storage/async-storage';
import { BRANDING_LOGO_KEY } from '../../application/branding';
import type { IBrandingStore } from '../../domain/services/IBrandingStore';

/** Keeps the last logo address on this device (in the browser, on web). */
export class AsyncBrandingStore implements IBrandingStore {
  load(): Promise<string | null> {
    return AsyncStorage.getItem(BRANDING_LOGO_KEY);
  }

  save(logoUri: string): Promise<void> {
    return AsyncStorage.setItem(BRANDING_LOGO_KEY, logoUri);
  }
}
