import React, { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadSavedLogo, refreshLogo } from '../../application/branding';
import type { IBrandingService } from '../../domain/services/IBrandingService';
import type { IBrandingStore } from '../../domain/services/IBrandingStore';

export interface BrandingContextValue {
  /** The server's CareCircle logo, or null while there is none (the built-in logo is used then). */
  readonly logoUri: string | null;
}

const BrandingContext = createContext<BrandingContextValue>({ logoUri: null });

interface BrandingProviderProps {
  /** Null when there is no backend (demo mode): the built-in logo is used. */
  service: IBrandingService | null;
  store: IBrandingStore;
  children: ReactNode;
}

/**
 * Finds the CareCircle logo when the app starts. It never holds anything up: the children show at
 * once, the last saved logo is used as soon as it is read from the phone, and the server's logo
 * replaces it if it answers. With no network the saved (or built-in) logo simply stays.
 */
export function BrandingProvider({ service, store, children }: BrandingProviderProps) {
  const [logoUri, setLogoUri] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const saved = await loadSavedLogo(store);
      if (!live) return;
      if (saved) setLogoUri(saved);
      if (!service) return;
      const fresh = await refreshLogo({ service, store }, saved);
      if (live) setLogoUri(fresh);
    })();
    return () => {
      live = false;
    };
  }, [service, store]);

  const value = useMemo(() => ({ logoUri }), [logoUri]);
  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>;
}

export function useBranding(): BrandingContextValue {
  return useContext(BrandingContext);
}
