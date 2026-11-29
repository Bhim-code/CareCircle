/**
 * Remembers which client a caregiver last looked at on the Health records screen, on this
 * device. Implementations: AsyncLastClientStore (device storage), MemoryLastClientStore (tests).
 */
export interface ILastClientStore {
  /** The saved client id, or null when nothing is saved or it cannot be read. */
  load(): Promise<string | null>;
  save(clientId: string): Promise<void>;
}
