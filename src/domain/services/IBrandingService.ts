import type { Branding } from '../entities/Branding';

/** Asks the server for the current CareCircle logo. No sign-in is needed. */
export interface IBrandingService {
  /** Resolves to null when the server's answer cannot be read. Rejects when it cannot be reached. */
  fetch(): Promise<Branding | null>;
}
