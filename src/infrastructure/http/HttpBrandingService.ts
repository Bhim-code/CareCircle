import { parseBranding } from '../../application/branding';
import type { Branding } from '../../domain/entities/Branding';
import type { IBrandingService } from '../../domain/services/IBrandingService';
import type { ApiClient } from './ApiClient';

/** Reads GET /branding from the CareCircle backend. No sign-in is needed, and none is sent. */
export class HttpBrandingService implements IBrandingService {
  constructor(
    private readonly api: ApiClient,
    private readonly timeoutMs?: number,
  ) {}

  async fetch(): Promise<Branding | null> {
    const body = await this.api.get<unknown>('/branding', { auth: false, timeoutMs: this.timeoutMs });
    return parseBranding(body, (link) => this.api.absoluteUrl(link));
  }
}
