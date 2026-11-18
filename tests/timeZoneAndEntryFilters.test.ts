import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ENTRY_PERIODS, periodFrom, periodLabel } from '../src/application/recordEntries';
import { currentTimeZone, timeZoneToSync } from '../src/application/timeZone';
import type { RecordEntryInput } from '../src/domain/entities/RecordEntry';
import { DemoProfileService } from '../src/infrastructure/demo/DemoProfileService';
import { DemoRecordEntryService } from '../src/infrastructure/demo/DemoRecordEntryService';
import { ApiClient } from '../src/infrastructure/http/ApiClient';
import { HttpProfileService } from '../src/infrastructure/http/HttpProfileService';
import { HttpRecordEntryService } from '../src/infrastructure/http/HttpRecordEntryService';
import { TokenStore } from '../src/infrastructure/http/TokenStore';
import { MemorySessionStorage } from '../src/infrastructure/storage/MemorySessionStorage';

const BASE = 'https://api.test';

async function client(respond: () => Response, calls: string[]) {
  const tokens = new TokenStore(new MemorySessionStorage());
  await tokens.set({ accessToken: 'a', refreshToken: 'r' });
  return new ApiClient({
    baseUrl: BASE,
    tokens,
    fetch: (async (input: string, init: RequestInit = {}) => {
      calls.push(`${init.method ?? 'GET'} ${String(input).replace(BASE, '')}${init.body ? ' ' + String(init.body) : ''}`);
      return respond();
    }) as unknown as typeof fetch,
  });
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('timeZoneToSync', () => {
  it('sends the phone zone only when it differs from the server', () => {
    assert.equal(timeZoneToSync('America/St_Johns', 'America/Halifax'), 'America/Halifax');
    assert.equal(timeZoneToSync('America/Halifax', 'America/Halifax'), null);
  });
  it('changes nothing when either side is unknown', () => {
    assert.equal(timeZoneToSync(undefined, 'America/Halifax'), null);
    assert.equal(timeZoneToSync('America/Halifax', undefined), null);
  });
  it('reads the phone zone', () => {
    const zone = currentTimeZone();
    assert.ok(zone === undefined || zone.length > 0);
  });
});

describe('profile service time zone', () => {
  it('sends PATCH /me with only the zone', async () => {
    const calls: string[] = [];
    const api = await client(() => json(200, { id: 'u', name: 'A' }), calls);
    await new HttpProfileService(api).updateTimezone('America/Halifax');
    assert.deepEqual(calls, ['PATCH /me {"timezone":"America/Halifax"}']);
  });
  it('rejects when the server refuses', async () => {
    const api = await client(() => json(422, { error: { code: 'validation_error', message: 'Unknown time zone.' } }), []);
    await assert.rejects(new HttpProfileService(api).updateTimezone('Nowhere/Land'));
  });
  it('the demo accepts a zone', async () => {
    await new DemoProfileService(0).updateTimezone('America/Halifax');
  });
});

describe('record periods', () => {
  it('names the periods', () => {
    assert.deepEqual(ENTRY_PERIODS, ['all', '30d', '7d']);
    assert.equal(periodLabel('7d'), 'Last 7 days');
    assert.equal(periodLabel('all'), 'All time');
  });
  it('turns a period into a first day in UTC', () => {
    const now = new Date('2026-11-17T15:00:00Z');
    assert.equal(periodFrom('all', now), undefined);
    assert.equal(periodFrom('7d', now), '2026-11-10');
    assert.equal(periodFrom('30d', now), '2026-10-18');
  });
});

describe('listing records with filters', () => {
  it('sends from and patientId, and nothing when there is no filter', async () => {
    const calls: string[] = [];
    const api = await client(() => json(200, []), calls);
    const service = new HttpRecordEntryService(api);
    await service.list('me');
    await service.list('me', { from: '2026-11-10' });
    await service.list('me', { from: '2026-11-10', patientId: 'p-1' });
    assert.deepEqual(calls, ['GET /entries', 'GET /entries?from=2026-11-10', 'GET /entries?from=2026-11-10&patientId=p-1']);
  });
  it('the demo narrows by day', async () => {
    const at = (iso: string): RecordEntryInput => ({
      kind: 'medical', clientName: 'Ana', title: iso, notes: '', occurredAt: iso, witnessName: null, location: null,
      severity: null, actionTaken: null, mood: null, medicineName: null, photoUri: null, patientId: 'demo-patient@demo.test',
    }) as unknown as RecordEntryInput;
    const service = new DemoRecordEntryService(0);
    const before = await service.list('demo-patient@demo.test');
    await service.add({ id: 'demo-patient@demo.test', name: 'Ana', role: 'patient' }, at('2020-01-01T10:00:00.000Z'));
    const all = await service.list('demo-patient@demo.test');
    assert.equal(all.length, before.length + 1);
    const recent = await service.list('demo-patient@demo.test', { from: '2021-01-01' });
    assert.equal(recent.length, before.length);
    assert.equal((await service.list('demo-patient@demo.test', { patientId: 'someone-else' })).length, 0);
  });
});
