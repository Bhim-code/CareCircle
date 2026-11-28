import { useCallback, useEffect, useState } from 'react';
import { describeServiceError } from '../../application/describeServiceError';
import type { Medicine, MedicineInput } from '../../domain/entities/Medicine';
import type { Person } from '../../domain/entities/Person';
import type { IMedicineService } from '../../domain/services/IMedicineService';

export type MedicinesStatus = 'loading' | 'ready' | 'error';

/** Either it worked, or a sentence the screen can show about why it did not. */
export type SaveResult = { readonly ok: true } | { readonly ok: false; readonly message: string };

/**
 * Loads the medicines the person may see (a patient's own, or those of a caregiver's patients).
 * Lets the screens try again, and, when `canManage`, add a medicine, change its dosage and stop it.
 */
export function useMedicines(service: IMedicineService, userId: string, enabled = true, canManage = false) {
  const [status, setStatus] = useState<MedicinesStatus>('loading');
  const [medicines, setMedicines] = useState<readonly Medicine[]>([]);
  // The patients a caregiver may add medicines for, and whose names label the lists.
  const [people, setPeople] = useState<readonly Person[]>([]);
  const [attempt, setAttempt] = useState(0);
  // Goes up each time a medicine is added or stopped, so today's doses and the alarms can reload.
  const [changeCount, setChangeCount] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setStatus('loading');
    service
      .list(userId)
      .then((loaded) => {
        if (!active) return;
        setMedicines(loaded);
        setStatus('ready');
      })
      .catch(() => {
        if (!active) return;
        setMedicines([]);
        setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [service, userId, enabled, attempt]);

  useEffect(() => {
    if (!enabled || !canManage) {
      setPeople([]);
      return;
    }
    let active = true;
    service
      .patients(userId)
      .then((found) => {
        if (active) setPeople(found);
      })
      .catch(() => {
        // Without names the lists still work; the add form asks the server, which says what is missing.
        if (active) setPeople([]);
      });
    return () => {
      active = false;
    };
  }, [service, userId, enabled, canManage, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  // A quiet reload, for when the server says a medicine or dose changed (the live line). The list
  // stays on screen while it loads. Afterwards changeCount goes up, so today's doses and the
  // coming week's alarms are loaded and set again too.
  const [reloads, setReloads] = useState(0);
  useEffect(() => {
    if (!enabled || reloads === 0) return;
    let active = true;
    service
      .list(userId)
      .then((loaded) => {
        if (!active) return;
        setMedicines(loaded);
        setStatus('ready');
        setChangeCount((count) => count + 1);
      })
      .catch(() => {
        // Keep what is on screen; the next change or the next opening of the app loads it again.
      });
    return () => {
      active = false;
    };
  }, [service, userId, enabled, reloads]);
  const refresh = useCallback(() => setReloads((count) => count + 1), []);

  const add = useCallback(
    async (input: MedicineInput): Promise<SaveResult> => {
      try {
        const created = await service.add(userId, input);
        setMedicines((current) => [...current, created]);
        setChangeCount((count) => count + 1);
        return { ok: true };
      } catch (error) {
        return { ok: false, message: describeServiceError(error) };
      }
    },
    [service, userId],
  );

  const changeDosage = useCallback(
    async (medicineId: string, dosage: string | null): Promise<SaveResult> => {
      try {
        const changed = await service.changeDosage(userId, medicineId, dosage);
        setMedicines((current) => current.map((item) => (item.id === medicineId ? changed : item)));
        setChangeCount((count) => count + 1);
        return { ok: true };
      } catch (error) {
        return { ok: false, message: describeServiceError(error) };
      }
    },
    [service, userId],
  );

  const stop = useCallback(
    async (medicineId: string): Promise<SaveResult> => {
      try {
        await service.stop(userId, medicineId);
        const stoppedAt = new Date().toISOString();
        setMedicines((current) =>
          current.map((item) => (item.id === medicineId && item.stoppedAt === null ? { ...item, stoppedAt } : item)),
        );
        setChangeCount((count) => count + 1);
        return { ok: true };
      } catch (error) {
        return { ok: false, message: describeServiceError(error) };
      }
    },
    [service, userId],
  );

  return { status, medicines, people, retry, refresh, add, changeDosage, stop, changeCount };
}
