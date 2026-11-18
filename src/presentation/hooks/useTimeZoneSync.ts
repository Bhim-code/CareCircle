import { useEffect, useRef } from 'react';
import { currentTimeZone, timeZoneToSync } from '../../application/timeZone';
import type { AuthUser } from '../../domain/entities/AuthUser';
import type { IProfileService } from '../../domain/services/IProfileService';

/**
 * Keeps the server's time zone for the person the same as the phone's, so reminders and shifts
 * follow them when they travel or change phones. It tries once for each zone it finds; a failure
 * is quiet and the next start of the app tries again.
 */
export function useTimeZoneSync(
  service: IProfileService | null,
  user: AuthUser | null,
  phoneZone: () => string | undefined = currentTimeZone,
): void {
  const tried = useRef<string | null>(null);
  const userId = user?.id;
  const serverZone = user?.timezone;

  useEffect(() => {
    if (!service || !userId) return;
    const wanted = timeZoneToSync(serverZone, phoneZone());
    if (wanted === null || tried.current === `${userId}:${wanted}`) return;
    tried.current = `${userId}:${wanted}`;
    service.updateTimezone(wanted).catch(() => {
      // Try again next time the app starts.
      tried.current = null;
    });
  }, [service, userId, serverZone, phoneZone]);
}
