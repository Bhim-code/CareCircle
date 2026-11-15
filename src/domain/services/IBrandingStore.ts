/**
 * Keeps the address of the last logo the server gave us, so the app can show it on the next
 * start without waiting for the network. Implementations: AsyncBrandingStore (device) and
 * MemoryBrandingStore (tests).
 */
export interface IBrandingStore {
  /** The saved logo address, or null when nothing is saved or the data is unreadable. */
  load(): Promise<string | null>;
  save(logoUri: string): Promise<void>;
}
