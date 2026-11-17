import type { Signature, SignatureInput } from '../entities/Signature';

/**
 * The signed-in person's initials and signature. Every method rejects with an error that has a
 * `code`, for example "network", "signature_locked" or "initials_taken".
 */
export interface ISignatureService {
  get(): Promise<Signature>;
  /** Sets them. Allowed once: afterwards only a supervisor or manager can change them. */
  set(input: SignatureInput): Promise<Signature>;
}
