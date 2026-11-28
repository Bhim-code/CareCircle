import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiClient } from '../src/infrastructure/http/ApiClient';
import { ApiError } from '../src/infrastructure/http/ApiError';
import { TokenStore } from '../src/infrastructure/http/TokenStore';
import { createXhrFetch } from '../src/infrastructure/http/xhrFetch';
import { MemorySessionStorage } from '../src/infrastructure/storage/MemorySessionStorage';

type Outcome =
  | { kind: 'load'; status: number; body: string; headers?: Record<string, string> }
  | { kind: 'error' }
  | { kind: 'hang' };

/** A fake XMLHttpRequest: records what was sent and answers with `outcome`. */
class FakeXhr {
  static sent: FakeXhr[] = [];
  method = '';
  url = '';
  headers: Record<string, string> = {};
  body: unknown;
  aborted = false;
  status = 0;
  statusText = '';
  responseText = '';
  private responseHeaders: Record<string, string> = {};
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;

  constructor(private readonly outcome: Outcome) {}

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  getResponseHeader(name: string) {
    const key = Object.keys(this.responseHeaders).find((k) => k.toLowerCase() === name.toLowerCase());
    return key ? this.responseHeaders[key] : null;
  }
  send(body?: unknown) {
    this.body = body;
    FakeXhr.sent.push(this);
    const outcome = this.outcome;
    setTimeout(() => {
      if (this.aborted) return;
      if (outcome.kind === 'load') {
        this.status = outcome.status;
        this.responseText = outcome.body;
        this.responseHeaders = outcome.headers ?? {};
        this.onload?.();
      } else if (outcome.kind === 'error') {
        this.onerror?.();
      }
    }, 0);
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
}

function setup(outcomes: Outcome[], options: { timeoutMs?: number } = {}) {
  FakeXhr.sent = [];
  const queue = [...outcomes];
  const fetchCalls: string[] = [];
  const storage = new MemorySessionStorage();
  const tokens = new TokenStore(storage);
  const client = new ApiClient({
    baseUrl: 'https://api.test',
    tokens,
    timeoutMs: options.timeoutMs,
    fetch: (async (input: string) => {
      fetchCalls.push(String(input));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch,
    upload: createXhrFetch(() => new FakeXhr(queue.shift() ?? { kind: 'error' }) as never),
  });
  return { client, tokens, fetchCalls };
}

function photoForm(): FormData {
  const form = new FormData();
  form.append('title', 'Lab report');
  return form;
}

describe('uploads on the phone go through XMLHttpRequest', () => {
  it('sends a FormData with XMLHttpRequest, with the sign-in token and no Content-Type', async () => {
    const { client, tokens, fetchCalls } = setup([{ kind: 'load', status: 201, body: '{"id":"d1"}' }]);
    await tokens.set({ accessToken: 'access-1', refreshToken: 'refresh-1' });
    const form = photoForm();

    const result = await client.post<{ id: string }>('/health-records', form);

    assert.deepEqual(result, { id: 'd1' });
    assert.equal(fetchCalls.length, 0, 'fetch is not used for the upload');
    const [xhr] = FakeXhr.sent;
    assert.equal(xhr.method, 'POST');
    assert.equal(xhr.url, 'https://api.test/health-records');
    assert.equal(xhr.body, form, 'the FormData is passed on as it is');
    assert.equal(xhr.headers.Authorization, 'Bearer access-1');
    assert.equal(xhr.headers['Content-Type'], undefined, 'the boundary is left to XMLHttpRequest');
  });

  it('keeps using fetch for ordinary JSON calls', async () => {
    const { client, fetchCalls } = setup([]);
    await client.get('/branding', { auth: false });
    assert.deepEqual(fetchCalls, ['https://api.test/branding']);
    assert.equal(FakeXhr.sent.length, 0);
  });

  it('turns a server refusal into the usual ApiError', async () => {
    const { client } = setup([
      {
        kind: 'load',
        status: 413,
        body: JSON.stringify({ error: { code: 'too_large', message: 'That file is too big.', fields: { file: 'That file is too big.' } } }),
      },
    ]);
    await assert.rejects(client.post('/health-records', photoForm(), { auth: false }), (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 413);
      assert.equal(error.code, 'too_large');
      assert.deepEqual(error.fields, { file: 'That file is too big.' });
      return true;
    });
  });

  it('reports a dropped connection as a network error', async () => {
    const { client } = setup([{ kind: 'error' }]);
    await assert.rejects(client.post('/entries/photo', photoForm(), { auth: false }), (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'network');
      return true;
    });
  });

  it('gives up after the time limit and cancels the upload', async () => {
    const { client } = setup([{ kind: 'hang' }]);
    await assert.rejects(client.post('/health-records', photoForm(), { auth: false, timeoutMs: 20 }), (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'timeout');
      return true;
    });
    assert.equal(FakeXhr.sent[0].aborted, true);
  });

  it('renews an expired sign-in and sends the upload again', async () => {
    // First upload is refused with 401; the refresh goes through fetch; the second upload succeeds.
    FakeXhr.sent = [];
    const queue: Outcome[] = [
      { kind: 'load', status: 401, body: JSON.stringify({ error: { code: 'token_expired', message: 'Expired.' } }) },
      { kind: 'load', status: 201, body: '{"id":"d2"}' },
    ];
    const storage = new MemorySessionStorage();
    const tokens = new TokenStore(storage);
    await tokens.set({ accessToken: 'old', refreshToken: 'refresh-1' });
    const client = new ApiClient({
      baseUrl: 'https://api.test',
      tokens,
      fetch: (async () =>
        new Response(JSON.stringify({ accessToken: 'new', refreshToken: 'refresh-2' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as unknown as typeof fetch,
      upload: createXhrFetch(() => new FakeXhr(queue.shift() ?? { kind: 'error' }) as never),
    });

    const result = await client.post<{ id: string }>('/health-records', photoForm());

    assert.deepEqual(result, { id: 'd2' });
    assert.equal(FakeXhr.sent.length, 2);
    assert.equal(FakeXhr.sent[1].headers.Authorization, 'Bearer new');
  });

  it('reads response headers, such as Retry-After on too many uploads', async () => {
    const { client } = setup([
      {
        kind: 'load',
        status: 429,
        body: JSON.stringify({ error: { code: 'too_many_requests', message: 'Slow down.' } }),
        headers: { 'Retry-After': '120' },
      },
    ]);
    await assert.rejects(client.post('/health-records', photoForm(), { auth: false }), (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.retryAfterSeconds, 120);
      return true;
    });
  });
});
