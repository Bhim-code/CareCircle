import { useCallback, useState } from 'react';
import {
  describeRecordError,
  isSignatureNeededError,
  type Recorded,
} from '../../application/doseRecording';
import type { ICaregiverDoseService } from '../../domain/services/ICaregiverDoseService';

/** Records one dose at a time as given or refused, and keeps the sentence for what went wrong. */
export function useDoseRecording(service: ICaregiverDoseService, onRecorded: (doseId: string, how: Recorded) => void) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [needsSignature, setNeedsSignature] = useState(false);

  const run = useCallback(
    async (doseId: string, how: Recorded, action: () => Promise<void>): Promise<boolean> => {
      setBusyId(doseId);
      setError('');
      setNeedsSignature(false);
      try {
        await action();
        onRecorded(doseId, how);
        return true;
      } catch (caught) {
        setError(describeRecordError(caught));
        setNeedsSignature(isSignatureNeededError(caught));
        // "Already taken" means the screen is behind; show it as done.
        if ((caught as { code?: unknown })?.code === 'already_taken' && how === 'given') onRecorded(doseId, how);
        return false;
      } finally {
        setBusyId(null);
      }
    },
    [onRecorded],
  );

  const give = useCallback((doseId: string) => run(doseId, 'given', () => service.give(doseId)), [run, service]);
  const refuse = useCallback(
    (doseId: string, reason: string) => run(doseId, 'refused', () => service.refuse(doseId, reason.trim())),
    [run, service],
  );
  const clearError = useCallback(() => {
    setError('');
    setNeedsSignature(false);
  }, []);

  return { busyId, error, needsSignature, give, refuse, clearError };
}
