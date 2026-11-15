import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BRANDING_LOGO_KEY, loadSavedLogo, parseBranding, refreshLogo } from '../src/application/branding';
import type { Branding } from '../src/domain/entities/Branding';
import type { IBrandingService } from '../src/domain/services/IBrandingService';
import type { IBrandingStore } from '../src/domain/services/IBrandingStore';
import { ApiClient } from '../src/infrastructure/http/ApiClient';
import { HttpBrandingService } from '../src/infrastructure/http/HttpBrandingService';
import { TokenStore } from '../src/infrastructure/http/TokenStore';
import { MemoryBrandingStore } from '../src/infrastructure/storage/MemoryBrandingStore';
import { MemorySessionStorage } from '../src/infrastructure/storage/MemorySessionStorage';

const BASE = 'https://api.test';
const same = (link: string) => link;

function answer(body: unknown) {
  return {
    appName: 'CareCircle',
    logo: { uri: `${BASE}/files/branding/logo?v=2`, custom: true, updatedAt: '2026-11-01T10:00:00Z' },
    mark: { uri: `${BASE}/files/branding/mark?v=1`, custom: false, updatedAt: null },
    ...(body as object),
  };
}

describe('parseBranding', () => {
  it('reads the wide logo, not the square mark', () => {
    assert.deepEqual(parseBranding(answer({}), same), { logoUri: `${BASE}/files/branding/logo?v=2` });
  });

  it('makes a relative link absolute', () => {
    const body = answer({ logo: { uri: '/files/branding/logo?v=3' } });
    const made = parseBranding(body, (link) => `${BASE}${link}`);
    assert.equal(made?.logoUri, `${BASE}/files/branding/logo?v=3`);
  });

  it('gives null for an answer it cannot read', () => {
    for (const bad of [null, undefined, 'x', 3, [], {}, { logo: null }, { logo: {} }, { logo: { uri: 5 } }, { logo: { uri: '  ' } }]) {
      assert.equal(parseBranding(bad, same), null);
    }
  });
});

class FakeService implements IBrandingService {
  constructor(private readonly result: Branding | null | Error) {}
  async fetch(): Promise<Branding | null> {
    if (this.result instanceof Error) throw this.result;
    return this.result;
  }
}

describe('refreshLogo', () => {
  it('shows the server logo and saves it when it is new', async () => {
    const store = new MemoryBrandingStore('old');
    const shown = await refreshLogo({ service: new FakeService({ logoUri: 'new' }), store }, 'old');
    assert.equal(shown, 'new');
    assert.equal(await store.load(), 'new');
  });

  it('saves the first logo it ever gets', async () => {
    const store = new MemoryBrandingStore();
    const shown = await refreshLogo({ service: new FakeService({ logoUri: 'first' }), store }, null);
    assert.equal(shown, 'first');
    assert.equal(await store.load(), 'first');
  });

  it('does not save again when the logo has not changed', async () => {
    let saves = 0;
    const store: IBrandingStore = { load: async () => 'same', save: async () => void saves++ };
    await refreshLogo({ service: new FakeService({ logoUri: 'same' }), store }, 'same');
    assert.equal(saves, 0);
  });

  it('keeps the saved logo when the server cannot be reached', async () => {
    const store = new MemoryBrandingStore('saved');
    const shown = await refreshLogo({ service: new FakeService(new Error('offline')), store }, 'saved');
    assert.equal(shown, 'saved');
    assert.equal(await store.load(), 'saved');
  });

  it('keeps the built-in logo (null) when offline on the first start', async () => {
    const shown = await refreshLogo(
      { service: new FakeService(new Error('offline')), store: new MemoryBrandingStore() },
      null,
    );
    assert.equal(shown, null);
  });

  it('keeps what it has when the answer cannot be read', async () => {
    const shown = await refreshLogo({ service: new FakeService(null), store: new MemoryBrandingStore('saved') }, 'saved');
    assert.equal(shown, 'saved');
  });

  it('still shows the new logo when saving it fails', async () => {
    const store: IBrandingStore = {
      load: async () => null,
      save: async () => {
        throw new Error('disk full');
      },
    };
    const shown = await refreshLogo({ service: new FakeService({ logoUri: 'new' }), store }, null);
    assert.equal(shown, 'new');
  });
});

describe('loadSavedLogo', () => {
  it('returns the saved address', async () => {
    assert.equal(await loadSavedLogo(new MemoryBrandingStore('a')), 'a');
  });

  it('returns null when nothing, a blank value or an error comes back', async () => {
    assert.equal(await loadSavedLogo(new MemoryBrandingStore()), null);
    assert.equal(await loadSavedLogo(new MemoryBrandingStore('   ')), null);
    const broken: IBrandingStore = {
      load: async () => {
        throw new Error('unreadable');
      },
      save: async () => undefined,
    };
    assert.equal(await loadSavedLogo(broken), null);
  });

  it('keeps the logo under its own key on the phone', () => {
    assert.equal(BRANDING_LOGO_KEY, 'carecircle.branding.logo');
  });
});

describe('HttpBrandingService', () => {
  function service(handler: (url: string, headers: Headers) => Response) {
    const calls: { url: string; auth: string | null }[] = [];
    const api = new ApiClient({
      baseUrl: BASE,
      tokens: new TokenStore(new MemorySessionStorage()),
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        calls.push({ url: String(input), auth: headers.get('Authorization') });
        return handler(String(input), headers);
      }) as typeof fetch,
    });
    return { calls, service: new HttpBrandingService(api) };
  }

  const ok = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

  it('reads /branding without signing in', async () => {
    const { calls, service: svc } = service(() => ok(answer({})));
    const branding = await svc.fetch();
    assert.equal(branding?.logoUri, `${BASE}/files/branding/logo?v=2`);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, `${BASE}/branding`);
    assert.equal(calls[0]?.auth, null);
  });

  it('makes a relative logo link absolute with the backend address', async () => {
    const { service: svc } = service(() => ok({ logo: { uri: '/files/branding/logo?v=9' } }));
    assert.equal((await svc.fetch())?.logoUri, `${BASE}/files/branding/logo?v=9`);
  });

  it('gives null for an unreadable answer and rejects when the server fails', async () => {
    assert.equal(await service(() => ok({ nothing: true })).service.fetch(), null);
    await assert.rejects(service(() => new Response('{}', { status: 500 })).service.fetch());
  });
});
