import type { Signature, SignatureInput } from '../../domain/entities/Signature';
import type { ISignatureService } from '../../domain/services/ISignatureService';

function fail(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

/** A signature kept in memory, so the screen can be tried without a backend. It can be set once, like the real one. */
export class DemoSignatureService implements ISignatureService {
  private saved: SignatureInput | null = null;

  constructor(private readonly latencyMs: number = 300) {}

  async get(): Promise<Signature> {
    await this.pause();
    return this.saved
      ? { initials: this.saved.initials, signature: this.saved.signature, locked: true }
      : { initials: 'DC', signature: null, locked: false };
  }

  async set(input: SignatureInput): Promise<Signature> {
    await this.pause();
    if (this.saved) throw fail('signature_locked', 'Your signature is already set.');
    this.saved = input;
    return { initials: input.initials, signature: input.signature, locked: true };
  }

  private pause(): Promise<void> {
    return this.latencyMs > 0 ? new Promise((resolve) => setTimeout(resolve, this.latencyMs)) : Promise.resolve();
  }
}
