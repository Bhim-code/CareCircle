import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { isAlreadyTaken, mergeReloaded } from '../../application/reminders';

export { isAlreadyTaken };
import type { Reminder } from '../../domain/entities/Reminder';
import type { IReminderService } from '../../domain/services/IReminderService';

export type RemindersStatus = 'loading' | 'ready' | 'error';

/** How often today's doses are loaded again while the app is open, so the server's status stays current. */
export const REMINDERS_REFRESH_MS = 2 * 60_000;

/** Loads one person's reminders for one day. Lets the screen try again and confirm a dose. */

export function useReminders(
  service: IReminderService,
  userId: string,
  day: string,
  enabled = true,
  /** Changes when the doses may have changed (a medicine was added or stopped), to load them again. */
  refreshKey = 0,
) {
  const [status, setStatus] = useState<RemindersStatus>('loading');
  const [reminders, setReminders] = useState<readonly Reminder[]>([]);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setStatus('loading');
    service
      .listForDay(userId, day)
      .then((loaded) => {
        if (!active) return;
        setReminders(loaded);
        setStatus('ready');
      })
      .catch(() => {
        if (!active) return;
        setReminders([]);
        setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [service, userId, day, enabled, attempt, refreshKey]);

  // Quiet reloads: no "Loading", and a failure keeps what is on screen.
  const [reloads, setReloads] = useState(0);
  useEffect(() => {
    if (!enabled || reloads === 0) return;
    let active = true;
    service
      .listForDay(userId, day)
      .then((loaded) => {
        if (active) setReminders((current) => mergeReloaded(current, loaded));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
    // Only a new reload request starts one; the full load above handles user and day changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloads]);

  // Load again from time to time and whenever the app comes back to the front.
  useEffect(() => {
    if (!enabled) return;
    const again = () => setReloads((count) => count + 1);
    const timer = setInterval(again, REMINDERS_REFRESH_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') again();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [enabled]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  /** Loads the doses again without showing "Loading" (for example when the alarm screen closes). */
  const refresh = useCallback(() => setReloads((count) => count + 1), []);

  /** Confirms one dose. Returns false if it could not be saved, so the screen can say so. */
  const acknowledge = useCallback(
    async (reminderId: string): Promise<boolean> => {
      try {
        await service.acknowledge(userId, reminderId);
      } catch {
        return false;
      }
      setReminders((current) =>
        current.map((item) => (item.id === reminderId ? { ...item, acknowledged: true } : item)),
      );
      return true;
    },
    [service, userId],
  );

  /** Records that the person skipped one dose. Returns false if it could not be saved. */
  const skip = useCallback(
    async (reminderId: string): Promise<boolean> => {
      try {
        await service.skip(userId, reminderId);
      } catch (error) {
        // The dose was already taken (on another phone, say): it is done, so show it as taken.
        if (isAlreadyTaken(error)) {
          setReminders((current) =>
            current.map((item) => (item.id === reminderId ? { ...item, acknowledged: true, skipped: false } : item)),
          );
          return true;
        }
        return false;
      }
      setReminders((current) =>
        current.map((item) => (item.id === reminderId ? { ...item, skipped: true } : item)),
      );
      return true;
    },
    [service, userId],
  );

  return { status, reminders, retry, refresh, acknowledge, skip };
}
