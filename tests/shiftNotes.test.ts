import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  describeNoteError,
  isNoteSignatureNeeded,
  moodLabel,
  newestFirst,
  noteDayLabel,
  noteMarks,
  validateNote,
} from '../src/application/shiftNotes';
import type { ShiftNote } from '../src/domain/entities/ShiftNote';
import { DemoShiftNoteService } from '../src/infrastructure/demo/DemoShiftNoteService';
import { ApiClient } from '../src/infrastructure/http/ApiClient';
import { ApiError } from '../src/infrastructure/http/ApiError';
import { HttpShiftNoteService, toHandover, toShiftNote } from '../src/infrastructure/http/HttpShiftNoteService';
import { TokenStore } from '../src/infrastructure/http/TokenStore';
import { MemorySessionStorage } from '../src/infrastructure/storage/MemorySessionStorage';

const BASE = 'https://api.test';
const SHIFT = { start: '07:00', end: '15:00', label: '7 am to 3 pm' };
const ROW = {
  id: 'n-1',
  patientId: 'p-1',
  day: '2026-11-16',
  shift: SHIFT,
  mood: 'settled',
  text: 'Quiet shift. Ate well.',
  writtenAt: '2026-11-16T19:00:00Z',
  writtenBy: { id: 'c-1', name: 'Sam Caregiver', role: 'caregiver' },
  initials: 'SC',
  signature: 'Sam C',
  late: false,
  correctedAt: null,
  correctedBy: null,
  correctionReason: null,
  originalText: null,
};
const note = (extra: Partial<ShiftNote> = {}): ShiftNote => ({
  id: 'n-1', patientId: 'p-1', day: '2026-11-16', shift: SHIFT, mood: null, text: 'x', writtenAt: '2026-11-16T19:00:00Z',
  writtenBy: 'Sam', initials: 'SC', signature: 'Sam C', late: false, correctedAt: null, correctionReason: null, ...extra,
});

async function client(respond: (method: string, path: string) => Response, calls: string[] = []) {
  const tokens = new TokenStore(new MemorySessionStorage());
  await tokens.set({ accessToken: 'a', refreshToken: 'r' });
  return new ApiClient({
    baseUrl: BASE,
    tokens,
    fetch: (async (input: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      const path = String(input).replace(BASE, '');
      calls.push(`${method} ${path}${init.body ? ' ' + String(init.body) : ''}`);
      return respond(method, path);
    }) as unknown as typeof fetch,
  });
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('shift note wording', () => {
  it('validates the note', () => {
    assert.ok(validateNote('   '));
    assert.ok(validateNote('x'.repeat(2001)));
    assert.equal(validateNote('All well'), '');
  });
  it('names moods and days', () => {
    assert.equal(moodLabel('restless'), 'Restless');
    assert.equal(moodLabel(null), '');
    assert.equal(noteDayLabel('2026-11-16'), 'Mon, Nov 16');
    assert.equal(noteDayLabel('nope'), 'nope');
  });
  it('marks late and corrected notes', () => {
    assert.deepEqual(noteMarks(note()), []);
    assert.deepEqual(noteMarks(note({ late: true, correctedAt: '2026-11-17T10:00:00Z' })), ['Written late', 'Corrected by a supervisor']);
  });
  it('lists the newest first', () => {
    const list = newestFirst([note({ id: 'a', day: '2026-11-14' }), note({ id: 'b', day: '2026-11-16' }), note({ id: 'c', day: '2026-11-15' })]);
    assert.deepEqual(list.map((n) => n.id), ['b', 'c', 'a']);
  });
  it('words the server errors', () => {
    assert.match(describeNoteError({ code: 'shift_not_started' }), /not started/);
    assert.match(describeNoteError({ code: 'shift_too_old' }), /7 days/);
    assert.match(describeNoteError({ code: 'signature_needed' }), /signature/);
    assert.match(describeNoteError({ code: 'network' }), /Cannot reach/);
    assert.equal(isNoteSignatureNeeded({ code: 'signature_needed' }), true);
    assert.equal(isNoteSignatureNeeded({ code: 'x' }), false);
  });
});

describe('reading what the backend sends', () => {
  it('reads a note and ignores extras', () => {
    const read = toShiftNote({ ...ROW, extra: 1 });
    assert.equal(read.writtenBy, 'Sam Caregiver');
    assert.equal(read.mood, 'settled');
    assert.equal(read.late, false);
    assert.equal(read.correctedAt, null);
  });
  it('drops a mood it does not know', () => {
    assert.equal(toShiftNote({ ...ROW, mood: 'strange' }).mood, null);
  });
  it('reads the handover', () => {
    const read = toHandover({ shifts: [SHIFT], currentDay: '2026-11-16', currentShift: SHIFT, lastNote: ROW, thisShift: [] });
    assert.equal(read.currentShift.label, '7 am to 3 pm');
    assert.equal(read.lastNote?.id, 'n-1');
    assert.equal(toHandover({ shifts: [], currentShift: SHIFT, lastNote: null, thisShift: [] }).lastNote, null);
  });
  it('rejects what it cannot read', () => {
    assert.throws(() => toShiftNote({ id: 1 }), ApiError);
    assert.throws(() => toHandover(null), ApiError);
    assert.throws(() => toHandover({ shifts: 'x' }), ApiError);
  });
});

describe('HttpShiftNoteService', () => {
  it('uses the handover, list and write routes', async () => {
    const calls: string[] = [];
    const api = await client((method, path) => {
      if (path.endsWith('/handover')) return json(200, { shifts: [SHIFT], currentDay: '2026-11-16', currentShift: SHIFT, lastNote: null, thisShift: [] });
      return method === 'POST' ? json(201, ROW) : json(200, [ROW]);
    }, calls);
    const service = new HttpShiftNoteService(api);
    assert.equal((await service.handover('p-1')).lastNote, null);
    assert.equal((await service.recent('p-1')).length, 1);
    const written = await service.write('p-1', { shiftStart: '07:00', text: ' Quiet ', mood: 'settled' });
    assert.equal(written.id, 'n-1');
    assert.deepEqual(calls, [
      'GET /patients/p-1/shift-notes/handover',
      'GET /patients/p-1/shift-notes',
      'POST /patients/p-1/shift-notes {"shiftStart":"07:00","text":"Quiet","mood":"settled"}',
    ]);
  });
  it('sends no mood when none is chosen', async () => {
    const calls: string[] = [];
    const api = await client(() => json(201, ROW), calls);
    await new HttpShiftNoteService(api).write('p-1', { shiftStart: '07:00', text: 'Fine', mood: null });
    assert.equal(calls[0], 'POST /patients/p-1/shift-notes {"shiftStart":"07:00","text":"Fine"}');
  });
  it('passes the server codes on', async () => {
    const api = await client(() => json(409, { error: { code: 'signature_needed', message: 'Set your signature.' } }));
    await assert.rejects(new HttpShiftNoteService(api).write('p-1', { shiftStart: '07:00', text: 'x', mood: null }), (e: unknown) => (e as { code?: string }).code === 'signature_needed');
  });
});

describe('DemoShiftNoteService', () => {
  const at = (hour: number) => () => new Date(2026, 10, 16, hour, 30);
  it('keeps a written note for the handover', async () => {
    const service = new DemoShiftNoteService(0, at(10));
    assert.equal((await service.handover('p-1')).lastNote, null);
    await service.write('p-1', { shiftStart: '07:00', text: 'Good morning', mood: 'settled' });
    const after = await service.handover('p-1');
    assert.equal(after.lastNote?.text, 'Good morning');
    assert.equal(after.thisShift.length, 1);
    assert.equal((await service.recent('p-2')).length, 0);
  });
  it('refuses a shift that has not started', async () => {
    const service = new DemoShiftNoteService(0, at(10));
    await assert.rejects(service.write('p-1', { shiftStart: '15:00', text: 'x', mood: null }), (e: unknown) => (e as { code?: string }).code === 'shift_not_started');
  });
  it('puts a night shift on the day it started', async () => {
    const service = new DemoShiftNoteService(0, () => new Date(2026, 10, 17, 2, 0));
    const handover = await service.handover('p-1');
    assert.equal(handover.currentShift.start, '23:00');
    const written = await service.write('p-1', { shiftStart: '23:00', text: 'Slept', mood: 'asleep' });
    assert.equal(written.day, '2026-11-16');
  });
});
