import type { IBrandingStore } from '../../domain/services/IBrandingStore';

/** Keeps the logo address in memory only. Used by tests. */
export class MemoryBrandingStore implements IBrandingStore {
  constructor(private saved: string | null = null) {}

  async load(): Promise<string | null> {
    return this.saved;
  }

  async save(logoUri: string): Promise<void> {
    this.saved = logoUri;
  }
}
