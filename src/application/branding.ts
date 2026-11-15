import type { Branding } from '../domain/entities/Branding';
import type { IBrandingService } from '../domain/services/IBrandingService';
import type { IBrandingStore } from '../domain/services/IBrandingStore';

/** Where the last logo address is kept on the phone. */
export const BRANDING_LOGO_KEY = 'carecircle.branding.logo';

/**
 * Reads the server's answer from GET /branding. Only the logo is used. A missing, blank or
 * unreadable logo gives null, so the app keeps the logo it already has.
 */
export function parseBranding(value: unknown, absoluteUrl: (link: string) => string): Branding | null {
  if (typeof value !== 'object' || value === null) return null;
  const logo = (value as { logo?: unknown }).logo;
  if (typeof logo !== 'object' || logo === null) return null;
  const uri = (logo as { uri?: unknown }).uri;
  if (typeof uri !== 'string' || uri.trim() === '') return null;
  return { logoUri: absoluteUrl(uri.trim()) };
}

/** Reads the saved logo address. Anything that goes wrong means no saved logo. */
export async function loadSavedLogo(store: IBrandingStore): Promise<string | null> {
  try {
    const saved = await store.load();
    return typeof saved === 'string' && saved.trim() !== '' ? saved : null;
  } catch {
    return null;
  }
}

/**
 * Asks the server for the logo and saves its address when it is new. Returns the address to
 * show: the server's when it answered, otherwise `current` (what the app already shows).
 * Never throws, so a missing network cannot break the start of the app.
 */
export async function refreshLogo(
  deps: { readonly service: IBrandingService; readonly store: IBrandingStore },
  current: string | null,
): Promise<string | null> {
  let branding: Branding | null;
  try {
    branding = await deps.service.fetch();
  } catch {
    return current;
  }
  if (!branding) return current;
  if (branding.logoUri !== current) {
    try {
      await deps.store.save(branding.logoUri);
    } catch {
      // Not saved: the logo still shows now, and the next start asks again.
    }
  }
  return branding.logoUri;
}
