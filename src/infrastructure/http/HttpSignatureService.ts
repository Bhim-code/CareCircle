import type { Signature, SignatureInput } from '../../domain/entities/Signature';
import type { ISignatureService } from '../../domain/services/ISignatureService';
import { ApiClient } from './ApiClient';
import { ApiError } from './ApiError';

function badAnswer(): ApiError {
  return new ApiError(200, 'bad_response', 'The server sent something the app could not read.');
}

/** Reads SignatureOut (backend/app/schemas/care_records.py). */
export function toSignature(value: unknown): Signature {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw badAnswer();
  const row = value as Record<string, unknown>;
  if (
    typeof row.initials !== 'string' ||
    !(row.signature === null || row.signature === undefined || typeof row.signature === 'string') ||
    typeof row.locked !== 'boolean'
  ) {
    throw badAnswer();
  }
  return { initials: row.initials, signature: typeof row.signature === 'string' ? row.signature : null, locked: row.locked };
}

/** The person's initials and signature from the CareCircle backend (GET and PUT /me/signature). */
export class HttpSignatureService implements ISignatureService {
  constructor(private readonly api: ApiClient) {}

  async get(): Promise<Signature> {
    return toSignature(await this.api.get<unknown>('/me/signature'));
  }

  async set(input: SignatureInput): Promise<Signature> {
    return toSignature(await this.api.put<unknown>('/me/signature', { initials: input.initials, signature: input.signature }));
  }
}
