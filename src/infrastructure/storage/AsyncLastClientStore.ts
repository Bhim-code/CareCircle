import AsyncStorage from '@react-native-async-storage/async-storage';
import { LAST_CLIENT_KEY } from '../../application/recordsView';
import type { ILastClientStore } from '../../domain/services/ILastClientStore';

/** Keeps the last client chosen on the Health records screen on this device. */
export class AsyncLastClientStore implements ILastClientStore {
  async load(): Promise<string | null> {
    try {
      return await AsyncStorage.getItem(LAST_CLIENT_KEY);
    } catch {
      return null;
    }
  }

  async save(clientId: string): Promise<void> {
    try {
      await AsyncStorage.setItem(LAST_CLIENT_KEY, clientId);
    } catch {
      // Not worth bothering anyone about: the screen opens on the first client instead.
    }
  }
}
