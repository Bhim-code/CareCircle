import { useCallback, useEffect, useState } from 'react';
import { describeNoteError, isNoteSignatureNeeded, newestFirst, validateNote } from '../../application/shiftNotes';
import type { Handover, ShiftNote, ShiftNoteInput } from '../../domain/entities/ShiftNote';
import type { IShiftNoteService } from '../../domain/services/IShiftNoteService';

export type ShiftNotesStatus = 'loading' | 'ready' | 'error';

/** Loads the handover and the last week of notes for one patient, and saves a new note. */
export function useShiftNotes(service: IShiftNoteService, patientId: string | null) {
  const [status, setStatus] = useState<ShiftNotesStatus>('loading');
  const [message, setMessage] = useState('');
  const [handover, setHandover] = useState<Handover | null>(null);
  const [notes, setNotes] = useState<readonly ShiftNote[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [saveError, setSaveError] = useState('');
  const [needsSignature, setNeedsSignature] = useState(false);

  useEffect(() => {
    if (patientId === null) return;
    let active = true;
    setStatus('loading');
    setHandover(null);
    setNotes([]);
    Promise.all([service.handover(patientId), service.recent(patientId)])
      .then(([loadedHandover, loadedNotes]) => {
        if (!active) return;
        setHandover(loadedHandover);
        setNotes(newestFirst(loadedNotes));
        setStatus('ready');
      })
      .catch((error) => {
        if (!active) return;
        setMessage(describeNoteError(error));
        setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [service, patientId, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  /** Returns true when saved. */
  const save = useCallback(
    async (input: ShiftNoteInput): Promise<boolean> => {
      if (patientId === null) return false;
      const found = validateNote(input.text);
      setProblem(found);
      setSaveError('');
      setNeedsSignature(false);
      if (found) return false;
      setSaving(true);
      try {
        await service.write(patientId, input);
        // Load again so the handover and the list show what the server saved.
        setAttempt((count) => count + 1);
        return true;
      } catch (error) {
        setSaveError(describeNoteError(error));
        setNeedsSignature(isNoteSignatureNeeded(error));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [service, patientId],
  );

  return { status, message, handover, notes, retry, saving, problem, saveError, needsSignature, save };
}
