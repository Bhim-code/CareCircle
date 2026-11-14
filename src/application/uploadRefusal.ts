/** What to say when the server refuses a file, if it did not say more itself. */
export interface RefusalDefaults {
  /** For a file that is too big, with the limit: "That file is too big. The most allowed is 10 MB." */
  readonly tooBig: string;
  /** For a file of the wrong type, with the allowed types. */
  readonly wrongType: string;
}

const TOO_BIG_CODES = ['payload_too_large', 'too_large'];

function read(error: unknown, key: string): unknown {
  return typeof error === 'object' && error !== null ? (error as Record<string, unknown>)[key] : undefined;
}

/**
 * The sentence for an upload the server refused because the file is too big (413) or of the
 * wrong type (415), or null for any other failure. The backend's own sentence is used when it
 * sent one (it says exactly what is wrong, and its limits can change); otherwise the app's
 * default is used, which names the limit or the allowed types. It reads only `status`, `code`,
 * `message`, `serverMessage` and `fields`, so it works for any error shaped like an ApiError.
 */
export function uploadRefusal(error: unknown, defaults: RefusalDefaults): string | null {
  const status = typeof read(error, 'status') === 'number' ? (read(error, 'status') as number) : 0;
  const code = typeof read(error, 'code') === 'string' ? (read(error, 'code') as string) : '';
  const message = typeof read(error, 'message') === 'string' ? (read(error, 'message') as string).trim() : '';
  const fromServer = read(error, 'serverMessage') === true && message !== '' ? message : '';
  const fields = read(error, 'fields');
  const fileField =
    typeof fields === 'object' && fields !== null && typeof (fields as Record<string, unknown>).file === 'string'
      ? ((fields as Record<string, string>).file).trim()
      : '';

  if (status === 413 || TOO_BIG_CODES.includes(code)) return fileField || fromServer || defaults.tooBig;
  if (status === 415 || code === 'unsupported_media_type') return fileField || fromServer || defaults.wrongType;
  return null;
}
