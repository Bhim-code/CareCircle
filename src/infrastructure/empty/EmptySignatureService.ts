import type { Signature, SignatureInput } from '../../domain/entities/Signature';
import type { ISignatureService } from '../../domain/services/ISignatureService';

/** Used when no backend address is set (and not in demo mode): there is nothing to sign with. */
export class EmptySignatureService implements ISignatureService {
  async get(): Promise<Signature> {
    return { initials: '', signature: null, locked: false };
  }

  async set(_input: SignatureInput): Promise<Signature> {
    throw Object.assign(new Error('No server is set up.'), { code: 'network' });
  }
}
