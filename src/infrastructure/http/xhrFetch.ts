/**
 * Sends a request with XMLHttpRequest and answers like fetch, for photo and document uploads
 * on the phone.
 *
 * Expo replaces the global fetch with its own, which cannot send a React Native file part
 * ({ uri, name, type }) in a FormData: it throws before anything is sent. React Native's
 * XMLHttpRequest still reads the file from its address on the phone, so uploads go through it.
 * Everything else keeps using fetch.
 *
 * Only what ApiClient reads is filled in: status, ok, headers.get() and text().
 */

type XhrLike = {
  open(method: string, url: string): void;
  setRequestHeader(name: string, value: string): void;
  getResponseHeader(name: string): string | null;
  send(body?: unknown): void;
  abort(): void;
  readonly status: number;
  readonly statusText?: string;
  readonly responseText: string;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  ontimeout: (() => void) | null;
  onabort: (() => void) | null;
};

function abortError(): Error {
  const error = new Error('The upload was cancelled.');
  error.name = 'AbortError';
  return error;
}

function headerEntries(headers: HeadersInit | undefined): [string, string][] {
  if (!headers) return [];
  if (Array.isArray(headers)) return headers.map(([name, value]) => [name, value]);
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    const entries: [string, string][] = [];
    headers.forEach((value, name) => entries.push([name, value]));
    return entries;
  }
  return Object.entries(headers as Record<string, string>);
}

/** Builds the fetch-like function. Tests pass a fake XMLHttpRequest. */
export function createXhrFetch(makeXhr: () => XhrLike = () => new XMLHttpRequest() as unknown as XhrLike): typeof fetch {
  return ((input: RequestInfo | URL, init: RequestInit = {}) =>
    new Promise<Response>((resolve, reject) => {
      const signal = init.signal ?? undefined;
      if (signal?.aborted) {
        reject(abortError());
        return;
      }

      const xhr = makeXhr();
      const onAbort = () => xhr.abort();
      const done = () => signal?.removeEventListener('abort', onAbort);

      xhr.onload = () => {
        done();
        const status = xhr.status;
        const text = xhr.responseText ?? '';
        resolve({
          status,
          ok: status >= 200 && status < 300,
          statusText: xhr.statusText ?? '',
          headers: { get: (name: string) => xhr.getResponseHeader(name) },
          text: async () => text,
        } as unknown as Response);
      };
      xhr.onerror = () => {
        done();
        reject(new TypeError('Network request failed'));
      };
      xhr.ontimeout = xhr.onerror;
      xhr.onabort = () => {
        done();
        reject(abortError());
      };

      xhr.open((init.method ?? 'GET').toUpperCase(), String(input));
      for (const [name, value] of headerEntries(init.headers)) xhr.setRequestHeader(name, value);
      signal?.addEventListener('abort', onAbort, { once: true });
      xhr.send(init.body ?? null);
    })) as typeof fetch;
}

export const xhrFetch: typeof fetch = createXhrFetch();
