import { useCallback, useEffect, useState } from 'react';
import { cleanSignature, describeSignatureError, validateSignature, type SignatureProblems } from '../../application/signature';
import type { Signature, SignatureInput } from '../../domain/entities/Signature';
import type { ISignatureService } from '../../domain/services/ISignatureService';

export type SignatureStatus = 'loading' | 'ready' | 'error';

/** Loads the person's initials and signature and saves them once. */
export function useSignature(service: ISignatureService, enabled = true) {
  const [status, setStatus] = useState<SignatureStatus>('loading');
  const [current, setCurrent] = useState<Signature | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState<SignatureProblems>({});
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setStatus('loading');
    service
      .get()
      .then((loaded) => {
        if (!active) return;
        setCurrent(loaded);
        setStatus('ready');
      })
      .catch(() => {
        if (active) setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [service, enabled, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  /** Returns true when saved. */
  const save = useCallback(
    async (input: SignatureInput): Promise<boolean> => {
      const found = validateSignature(input);
      setProblems(found);
      setMessage('');
      if (found.initials || found.signature) return false;
      setSaving(true);
      try {
        setCurrent(await service.set(cleanSignature(input)));
        return true;
      } catch (error) {
        setMessage(describeSignatureError(error));
        // The server may already have one (set on another phone): look again.
        if ((error as { code?: unknown })?.code === 'signature_locked') setAttempt((count) => count + 1);
        return false;
      } finally {
        setSaving(false);
      }
    },
    [service],
  );

  return { status, current, saving, problems, message, retry, save };
}
