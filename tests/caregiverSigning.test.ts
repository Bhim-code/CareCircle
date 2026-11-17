import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeAction } from '../src/application/accessLog';
import {
  applyRecorded,
  canRecordAgain,
  canRecordNow,
  describeRecordError,
  isSignatureNeededError,
  validateRefusal,
} from '../src/application/doseRecording';
import { cleanSignature, describeSignatureError, validateSignature } from '../src/application/signature';
import type { PatientDose } from '../src/domain/entities/PatientDose';
import { DemoCaregiverDoseService } from '../src/infrastructure/demo/DemoCaregiverDoseService';
import { DemoSignatureService } from '../src/infrastructure/demo/DemoSignatureService';
import { ApiClient } from '../src/infrastructure/http/ApiClient';
import { ApiError } from '../src/infrastructure/http/ApiError';
import { HttpCaregiverDoseService } from '../src/infrastructure/http/HttpCaregiverDoseService';
import { HttpSignatureService, toSignature } from '../src/infrastructure/http/HttpSignatureService';
import { TokenStore } from '../src/infrastructure/http/TokenStore';
import { MemorySessionStorage } from '../src/infrastructure/storage/MemorySessionStorage';

const BASE = 'https://api.test';
const NOW = new Date(2026, 10, 16, 12, 0);
const dose = (minutesFromNow: number, extra: Partial<PatientDose> = {}): PatientDose => ({
  id: 'd-1',
  patientId: 'p-1',
  patientName: 'Ana',
  medicineName: 'Metformin',
  scheduledAt: new Date(NOW.getTime() + minutesFromNow * 60_000).toISOString(),
  acknowledged: false,
  ...extra,
});

async function client(respond: (method: string, path: string, body: unknown) => Response, calls: string[] = []) {
  const tokens = new TokenStore(new MemorySessionStorage());
  await tokens.set({ accessToken: 'a', refreshToken: 'r' });
  return new ApiClient({
    baseUrl: BASE,
    tokens,
    fetch: (async (input: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      const path = String(input).replace(BASE, '');
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push(`${method} ${path}${body ? ' ' + JSON.stringify(body) : ''}`);
      return respond(method, path, body);
    }) as unknown as typeof fetch,
  });
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('access log wording for the new actions', () => {
  it('says plainly what a dose record or a medicine change was', () => {
    assert.equal(describeAction('dose.given'), 'Recorded that a dose was given');
    assert.equal(describeAction('dose.refused'), 'Recorded that a dose was refused');
    assert.equal(describeAction('medicine.stop'), 'Stopped a medicine');
    assert.equal(describeAction('shiftnotes.write'), 'Wrote a shift note');
  });
});

describe('validateSignature', () => {
  it('accepts good input and cleans it', () => {
    assert.deepEqual(validateSignature({ initials: 'sc', signature: 'Sam Caregiver' }), {});
    assert.deepEqual(cleanSignature({ initials: ' sc ', signature: ' Sam ' }), { initials: 'SC', signature: 'Sam' });
  });
  it('explains what is wrong', () => {
    assert.ok(validateSignature({ initials: '', signature: 'Sam' }).initials);
    assert.ok(validateSignature({ initials: 'ABCDE', signature: 'Sam' }).initials);
    assert.ok(validateSignature({ initials: 'SC', signature: 'S' }).signature);
    assert.ok(validateSignature({ initials: 'SC', signature: 'x'.repeat(61) }).signature);
  });
  it('words the backend errors', () => {
    assert.match(describeSignatureError({ code: 'signature_locked' }), /already set/);
    assert.match(describeSignatureError({ code: 'initials_taken' }), /initials/);
    assert.equal(describeSignatureError(Object.assign(new Error('Try SC2 or SCA.'), { code: 'initials_taken', serverMessage: true })), 'Try SC2 or SCA.');
    assert.match(describeSignatureError({ code: 'network' }), /Cannot reach/);
  });
});

describe('recording a dose', () => {
  it('allows a dose due within the hour or already past', () => {
    assert.equal(canRecordNow(dose(60), NOW), true);
    assert.equal(canRecordNow(dose(-120), NOW), true);
    assert.equal(canRecordNow(dose(61), NOW), false);
  });
  it('does not offer a dose already taken', () => {
    assert.equal(canRecordAgain(dose(0, { acknowledged: true })), false);
    assert.equal(canRecordAgain(dose(0)), true);
  });
  it('needs a reason to refuse', () => {
    assert.ok(validateRefusal('  '));
    assert.ok(validateRefusal('x'.repeat(201)));
    assert.equal(validateRefusal('Said it upsets the stomach'), '');
  });
  it('words each refusal from the server', () => {
    assert.match(describeRecordError({ code: 'not_due' }), /not due yet/);
    assert.match(describeRecordError({ code: 'already_taken' }), /already/);
    assert.match(describeRecordError({ code: 'signature_needed' }), /signature/);
    assert.equal(isSignatureNeededError({ code: 'signature_needed' }), true);
    assert.equal(isSignatureNeededError({ code: 'x' }), false);
  });
  it('shows a recorded dose at once', () => {
    const [given] = applyRecorded([dose(0)], 'd-1', 'given');
    assert.equal(given.acknowledged, true);
    const [refused] = applyRecorded([dose(0)], 'd-1', 'refused');
    assert.equal(refused.skipped, true);
    assert.equal(refused.acknowledged, false);
    assert.equal(applyRecorded([dose(0)], 'other', 'given')[0].acknowledged, false);
  });
});

describe('HttpSignatureService', () => {
  it('reads and sets the signature', async () => {
    const calls: string[] = [];
    const api = await client(
      (method) => json(200, method === 'GET' ? { initials: 'SC', signature: null, locked: false, setAt: null } : { initials: 'SC', signature: 'Sam C', locked: true, setAt: 'x' }),
      calls,
    );
    const service = new HttpSignatureService(api);
    assert.deepEqual(await service.get(), { initials: 'SC', signature: null, locked: false });
    assert.deepEqual(await service.set({ initials: 'SC', signature: 'Sam C' }), { initials: 'SC', signature: 'Sam C', locked: true });
    assert.deepEqual(calls, ['GET /me/signature', 'PUT /me/signature {"initials":"SC","signature":"Sam C"}']);
  });
  it('passes the 409 codes on', async () => {
    const api = await client(() => json(409, { error: { code: 'signature_locked', message: 'Already set.' } }));
    await assert.rejects(new HttpSignatureService(api).set({ initials: 'SC', signature: 'Sam' }), (e: unknown) => e instanceof ApiError && e.code === 'signature_locked');
  });
  it('rejects an answer it cannot read', () => {
    assert.throws(() => toSignature({ initials: 1 }), ApiError);
    assert.throws(() => toSignature(null), ApiError);
  });
});

describe('HttpCaregiverDoseService give and refuse', () => {
  it('calls the give and refuse routes', async () => {
    const calls: string[] = [];
    const api = await client(() => new Response(null, { status: 204 }), calls);
    const service = new HttpCaregiverDoseService(api);
    await service.give('r-1');
    await service.refuse('r-2', 'Felt sick');
    assert.deepEqual(calls, ['POST /reminders/r-1/give', 'POST /reminders/r-2/refuse {"reason":"Felt sick"}']);
  });
  it('passes not_due on', async () => {
    const api = await client(() => json(422, { error: { code: 'not_due', message: 'Too early.' } }));
    await assert.rejects(new HttpCaregiverDoseService(api).give('r-1'), (e: unknown) => (e as { code?: string }).code === 'not_due');
  });
});

describe('demo services', () => {
  it('a demo dose shows as given or refused after recording', async () => {
    const service = new DemoCaregiverDoseService(0);
    const before = await service.listForDay('2026-11-16');
    await service.give(before[1].id);
    await service.refuse(before[2].id, 'No');
    const after = await service.listForDay('2026-11-16');
    assert.equal(after[1].acknowledged, true);
    assert.equal(after[2].skipped, true);
  });
  it('the demo signature can be set once', async () => {
    const service = new DemoSignatureService(0);
    assert.equal((await service.get()).locked, false);
    assert.equal((await service.set({ initials: 'SC', signature: 'Sam' })).locked, true);
    await assert.rejects(service.set({ initials: 'SC', signature: 'Sam' }), (e: unknown) => (e as { code?: string }).code === 'signature_locked');
  });
});
