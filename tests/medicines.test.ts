import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addedByText,
  blankMedicineDraft,
  dosageText,
  groupByPatient,
  isMedicineActive,
  medicineDatesText,
  scheduleText,
  sortMedicines,
  validateDosage,
  validateMedicineDraft,
} from '../src/application/medicines';
import { dayKey } from '../src/application/reminders';
import { hasPermission, MEDICINES_MANAGE } from '../src/application/permissions';
import { describeServiceError } from '../src/application/describeServiceError';
import type { Medicine } from '../src/domain/entities/Medicine';
import { DemoMedicineService } from '../src/infrastructure/demo/DemoMedicineService';
import { DemoReminderService } from '../src/infrastructure/demo/DemoReminderService';
import { DEMO_CAREGIVER_ID, DEMO_PATIENT_ID } from '../src/infrastructure/demo/demoIds';
import { ApiClient } from '../src/infrastructure/http/ApiClient';
import { ApiError } from '../src/infrastructure/http/ApiError';
import { HttpMedicineService } from '../src/infrastructure/http/HttpMedicineService';
import { TokenStore } from '../src/infrastructure/http/TokenStore';
import { MemorySessionStorage } from '../src/infrastructure/storage/MemorySessionStorage';

const NOW = new Date(2026, 9, 29, 10, 0, 0); // 29 Oct 2026, 10:00 local

function draft(over: Partial<ReturnType<typeof blankMedicineDraft>> = {}) {
  return { ...blankMedicineDraft(NOW), name: 'Metformin', times: ['8:00 AM'], ...over };
}

describe('validateMedicineDraft', () => {
  it('accepts a good form and turns it into the backend shape', () => {
    const result = validateMedicineDraft(draft({ times: ['8:30 PM', '8:00 AM'] }), NOW);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.input, {
        name: 'Metformin',
        dosage: null,
        patientId: null,
        times: ['08:00', '20:30'],
        startDate: '2026-10-29',
        endDate: null,
      });
    }
  });

  it('asks for a name and at least one time', () => {
    const result = validateMedicineDraft(draft({ name: '  ', times: [''] }), NOW);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.errors.name, "Enter the medicine's name.");
      assert.equal(result.errors.times, 'Add at least one time.');
    }
  });

  it('points at the exact time box that is wrong or repeated', () => {
    const result = validateMedicineDraft(draft({ times: ['8:00 AM', 'soon', '08:00'] }), NOW);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.errors.timeAt?.[0], undefined);
      assert.equal(result.errors.timeAt?.[1], 'Write a time like 8:00 AM or 20:30.');
      assert.equal(result.errors.timeAt?.[2], 'This time is already listed.');
    }
  });

  it('checks the dates', () => {
    const before = validateMedicineDraft(draft({ endDate: '2026-10-01' }), NOW);
    assert.equal(before.ok, false);
    if (!before.ok) assert.equal(before.errors.endDate, 'The end date cannot be before the start date.');

    const passed = validateMedicineDraft(draft({ startDate: '2026-09-01', endDate: '2026-10-01' }), NOW);
    assert.equal(passed.ok, false);
    if (!passed.ok) assert.equal(passed.errors.endDate, 'The end date has already passed.');

    const bad = validateMedicineDraft(draft({ startDate: 'tomorrow' }), NOW);
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.ok(bad.errors.startDate);

    const fine = validateMedicineDraft(draft({ endDate: '2026-11-05' }), NOW);
    assert.equal(fine.ok, true);
    if (fine.ok) assert.equal(fine.input.endDate, '2026-11-05');
  });
});

describe('medicine list helpers', () => {
  const base = { patientId: 'p-1', dosage: null, addedBy: null, times: ['08:00'], startDate: '2026-10-01', endDate: null, stoppedAt: null };
  const active: Medicine = { id: 'a', name: 'Zinc', ...base };
  const stopped: Medicine = { id: 'b', name: 'Aspirin', ...base, stoppedAt: '2026-10-20T12:00:00.000Z' };
  const ended: Medicine = { id: 'c', name: 'Cough syrup', ...base, endDate: '2026-10-10' };
  const alsoActive: Medicine = { id: 'd', name: 'Calcium', ...base };

  it('tells active from stopped and ended', () => {
    assert.equal(isMedicineActive(active, '2026-10-29'), true);
    assert.equal(isMedicineActive(stopped, '2026-10-29'), false);
    assert.equal(isMedicineActive(ended, '2026-10-29'), false);
    assert.equal(isMedicineActive({ ...ended, endDate: '2026-10-29' }, '2026-10-29'), true);
  });

  it('lists active medicines first, each group in alphabetical order', () => {
    const order = sortMedicines([stopped, active, ended, alsoActive], '2026-10-29').map((m) => m.name);
    assert.deepEqual(order, ['Calcium', 'Zinc', 'Aspirin', 'Cough syrup']);
  });

  it('writes the schedule and dates in plain words', () => {
    assert.equal(scheduleText(['08:00', '20:30']), '8:00 AM, 8:30 PM');
    assert.equal(medicineDatesText(active, '2026-10-29'), 'Every day from Oct 1, 2026');
    assert.equal(medicineDatesText({ ...active, endDate: '2026-11-05' }, '2026-10-29'), 'Every day from Oct 1, 2026 until Nov 5, 2026');
    assert.equal(medicineDatesText(ended, '2026-10-29'), 'Ended on Oct 10, 2026');
    assert.match(medicineDatesText(stopped, '2026-10-29'), /^Stopped on Oct (19|20|21), 2026$/);
  });
});

describe('describeServiceError', () => {
  it('gives a useful sentence for each kind of failure', () => {
    assert.match(describeServiceError(new ApiError(0, 'network', 'x')), /Cannot reach the server/);
    assert.match(describeServiceError(new ApiError(429, 'too_many_requests', 'x')), /Too many requests/);
    assert.match(describeServiceError(new ApiError(401, 'session_expired', 'x')), /sign-in has ended/);
    assert.match(describeServiceError(new ApiError(403, 'forbidden', 'x')), /not allowed/);
    assert.match(describeServiceError(new Error('boom')), /could not save/);
    assert.match(describeServiceError(undefined), /could not save/);
  });
});

// ------------------------------------------------------------ HTTP service

const BASE = 'https://api.test';
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function httpSetup(handler: (url: string, method: string, body: unknown) => Response) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const tokens = new TokenStore(new MemorySessionStorage());
  await tokens.set({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  const api = new ApiClient({
    baseUrl: BASE,
    tokens,
    fetch: (async (input: string, init: RequestInit = {}) => {
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
      const call = { url: String(input).replace(BASE, ''), method: init.method ?? 'GET', body };
      calls.push(call);
      return handler(call.url, call.method, body);
    }) as unknown as typeof fetch,
  });
  return { service: new HttpMedicineService(api), calls };
}

const ROW = { id: 'm-1', patientId: 'p-1', name: 'Metformin', dosage: '500 mg, 1 tablet', addedBy: { id: 'u-1', name: 'Sam Caregiver', role: 'caregiver' }, times: ['20:30', '08:00'], startDate: '2026-10-29', endDate: null, stoppedAt: null };

describe('HttpMedicineService', () => {
  it('lists medicines with their times in order', async () => {
    const { service, calls } = await httpSetup(() => json(200, [ROW]));
    const list = await service.list('u');
    assert.deepEqual(calls.map((c) => `${c.method} ${c.url}`), ['GET /medicines']);
    assert.deepEqual(list, [{ ...ROW, times: ['08:00', '20:30'] }]);
    assert.equal(list[0].addedBy?.name, 'Sam Caregiver');
  });

  it('adds a medicine, sending an end date only when there is one', async () => {
    const { service, calls } = await httpSetup(() => json(201, ROW));
    const created = await service.add('u', { name: 'Metformin', dosage: null, patientId: null, times: ['08:00'], startDate: '2026-10-29', endDate: null });
    assert.equal(created.id, 'm-1');
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].url, '/medicines');
    assert.deepEqual(calls[0].body, { name: 'Metformin', times: ['08:00'], startDate: '2026-10-29' });

    await service.add('u', { name: 'Metformin', dosage: null, patientId: null, times: ['08:00'], startDate: '2026-10-29', endDate: '2026-11-05' });
    assert.equal((calls[1].body as { endDate: string }).endDate, '2026-11-05');
  });

  it('sends the dosage and the patient when a caregiver adds a medicine', async () => {
    const { service, calls } = await httpSetup(() => json(201, ROW));
    await service.add('u', { name: 'Metformin', dosage: '500 mg, 1 tablet', patientId: 'p-1', times: ['08:00'], startDate: '2026-10-29', endDate: null });
    assert.deepEqual(calls[0].body, { name: 'Metformin', dosage: '500 mg, 1 tablet', patientId: 'p-1', times: ['08:00'], startDate: '2026-10-29' });
  });

  it('changes only the dosage with PATCH, and sends null to clear it', async () => {
    const { service, calls } = await httpSetup(() => json(200, { ...ROW, dosage: null }));
    const changed = await service.changeDosage('u', 'm-1', null);
    assert.deepEqual(calls.map((c) => `${c.method} ${c.url}`), ['PATCH /medicines/m-1']);
    assert.deepEqual(calls[0].body, { dosage: null });
    assert.equal(changed.dosage, null);
  });

  it('lists a caregiver’s patients from the active care links only', async () => {
    const { service, calls } = await httpSetup(() =>
      json(200, [
        { status: 'active', patient: { id: 'p-2', name: 'Bob' } },
        { status: 'pending', patient: { id: 'p-3', name: 'Cy' } },
        { status: 'active', patient: { id: 'p-1', name: 'Ana' } },
        { status: 'active', patient: { id: 'p-1', name: 'Ana' } },
      ]),
    );
    const people = await service.patients('u');
    assert.deepEqual(calls.map((c) => c.url), ['/care-links']);
    assert.deepEqual(people, [{ id: 'p-1', name: 'Ana' }, { id: 'p-2', name: 'Bob' }]);
  });

  it('shows a medicine with no dosage or adder as plain nulls', async () => {
    const { service } = await httpSetup(() => json(200, [{ ...ROW, dosage: null, addedBy: null }]));
    const [medicine] = await service.list('u');
    assert.equal(medicine.dosage, null);
    assert.equal(medicine.addedBy, null);
  });

  it('refuses a medicine that has no patient', async () => {
    const { patientId: _patientId, ...noPatient } = ROW;
    const { service } = await httpSetup(() => json(200, [noPatient]));
    await assert.rejects(service.list('u'), (error: ApiError) => error.code === 'bad_response');
  });

  it('stops a medicine with DELETE', async () => {
    const { service, calls } = await httpSetup(() => new Response(null, { status: 204 }));
    await service.stop('u', 'm-1');
    assert.deepEqual(calls.map((c) => `${c.method} ${c.url}`), ['DELETE /medicines/m-1']);
  });

  it('refuses a list with one unreadable medicine instead of hiding it', async () => {
    const { service } = await httpSetup(() => json(200, [ROW, { ...ROW, id: 'm-2', times: ['8am'] }]));
    await assert.rejects(service.list('u'), (error: ApiError) => error.code === 'bad_response');
  });

  it('passes the backend error code along', async () => {
    const { service } = await httpSetup(() => json(403, { error: { code: 'forbidden', message: 'No.' } }));
    await assert.rejects(service.list('u'), (error: ApiError) => error.code === 'forbidden');
  });
});

// ------------------------------------------------------------ demo services

describe('DemoMedicineService and the demo reminders', () => {
  it('starts with the four demo medicines and only for the demo patient', async () => {
    const medicines = new DemoMedicineService(0);
    assert.equal((await medicines.list(DEMO_PATIENT_ID)).length, 4);
    assert.equal((await medicines.list(DEMO_CAREGIVER_ID)).length, 4);
    assert.deepEqual(await medicines.list('someone-else'), []);
    await assert.rejects(medicines.add('someone-else', { name: 'X', dosage: null, patientId: null, times: ['08:00'], startDate: '2026-10-29', endDate: null }));
  });

  it('lets the caregiver manage and the patient only look', async () => {
    const medicines = new DemoMedicineService(0);
    const input = { name: 'X', dosage: null, patientId: null, times: ['08:00'], startDate: '2026-10-29', endDate: null };
    await assert.rejects(medicines.add(DEMO_PATIENT_ID, input), (error: { status: number }) => error.status === 403);
    await assert.rejects(medicines.stop(DEMO_PATIENT_ID, 'demo-med-1'), (error: { status: number }) => error.status === 403);
    await assert.rejects(medicines.changeDosage(DEMO_PATIENT_ID, 'demo-med-1', '1 mg'), (error: { status: number }) => error.status === 403);
    assert.deepEqual(await medicines.patients(DEMO_PATIENT_ID), []);
    assert.equal((await medicines.patients(DEMO_CAREGIVER_ID)).length, 1);
  });

  it('changes a dosage and shows it on the doses', async () => {
    const medicines = new DemoMedicineService(0);
    const reminders = new DemoReminderService(0, medicines);
    const changed = await medicines.changeDosage(DEMO_CAREGIVER_ID, 'demo-med-2', '1000 mg');
    assert.equal(changed.dosage, '1000 mg');
    const today = await reminders.listForDay(DEMO_PATIENT_ID, dayKey(new Date()));
    assert.equal(today.find((r) => r.medicineName === 'Metformin')?.dosage, '1000 mg');
  });

  it('adds and stops, and stopping twice is harmless', async () => {
    const medicines = new DemoMedicineService(0);
    const created = await medicines.add(DEMO_CAREGIVER_ID, { name: 'Iron', dosage: '30 mg', patientId: null, times: ['22:00', '07:00'], startDate: '2026-10-29', endDate: null });
    assert.equal(created.dosage, '30 mg');
    assert.equal(created.addedBy?.name, 'Sam Caregiver');
    assert.deepEqual(created.times, ['07:00', '22:00']);
    await medicines.stop(DEMO_CAREGIVER_ID, created.id);
    await medicines.stop(DEMO_CAREGIVER_ID, created.id);
    const found = (await medicines.list(DEMO_PATIENT_ID)).find((m) => m.id === created.id);
    assert.ok(found?.stoppedAt);
    await assert.rejects(medicines.stop(DEMO_CAREGIVER_ID, 'nope'));
  });

  it("makes the demo doses from the medicines, and drops a stopped one from the days after", async () => {
    const medicines = new DemoMedicineService(0);
    const reminders = new DemoReminderService(0, medicines);
    const today = dayKey(new Date());
    const tomorrow = dayKey(new Date(Date.now() + 24 * 60 * 60 * 1000));

    const before = await reminders.listForDay(DEMO_PATIENT_ID, today);
    assert.equal(before.length, 4);
    assert.ok(before.every((r) => r.id.includes('demo-med-')));
    assert.equal((await reminders.listForDay(DEMO_PATIENT_ID, tomorrow)).length, 4);

    await medicines.stop(DEMO_CAREGIVER_ID, 'demo-med-2');

    // Tomorrow never has a dose of a stopped medicine, whatever time it is now.
    const after = await reminders.listForDay(DEMO_PATIENT_ID, tomorrow);
    assert.equal(after.length, 3);
    assert.equal(after.some((r) => r.medicineName === 'Metformin'), false);
    // Today keeps doses whose time has already passed, so the history stays true.
    const todayAfter = await reminders.listForDay(DEMO_PATIENT_ID, today);
    assert.ok(todayAfter.length === 3 || todayAfter.length === 4);
  });
});

// ------------------------------------------------------------ dosage, adder, patient picker

describe('dosage on the form', () => {
  it('trims the dosage, and sends null when it is empty', () => {
    const filled = validateMedicineDraft(draft({ dosage: '  500 mg, 1 tablet  ' }), NOW);
    assert.equal(filled.ok && filled.input.dosage, '500 mg, 1 tablet');
    const empty = validateMedicineDraft(draft({ dosage: '   ' }), NOW);
    assert.equal(empty.ok && empty.input.dosage, null);
  });

  it('refuses a dosage longer than the backend takes', () => {
    const result = validateMedicineDraft(draft({ dosage: 'x'.repeat(101) }), NOW);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.errors.dosage ?? '', /under 100/);
    assert.equal(validateDosage('x'.repeat(100)).ok, true);
    assert.equal(validateDosage('x'.repeat(101)).ok, false);
  });

  it('clears the dosage when the box is emptied', () => {
    assert.deepEqual(validateDosage('  '), { ok: true, dosage: null });
    assert.deepEqual(validateDosage(' 5 mg '), { ok: true, dosage: '5 mg' });
  });

  it('shows a dosage line only when there is a dosage', () => {
    assert.equal(dosageText('500 mg'), 'Dosage: 500 mg');
    assert.equal(dosageText('  '), null);
    assert.equal(dosageText(null), null);
    assert.equal(dosageText(undefined), null);
  });
});

describe('choosing the patient', () => {
  it('asks a caregiver with several patients to choose one, and sends the choice', () => {
    const missing = validateMedicineDraft(draft(), NOW, true);
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.errors.patientId, 'Choose who this medicine is for.');
    const chosen = validateMedicineDraft(draft({ patientId: 'p-2' }), NOW, true);
    assert.equal(chosen.ok && chosen.input.patientId, 'p-2');
  });

  it('does not ask a caregiver with one patient', () => {
    const result = validateMedicineDraft(draft(), NOW, false);
    assert.equal(result.ok && result.input.patientId, null);
  });
});

describe('who added a medicine, and the grouping by patient', () => {
  const base = { dosage: null, times: ['08:00'], startDate: '2026-10-01', endDate: null, stoppedAt: null };
  const a1: Medicine = { id: 'a1', patientId: 'p-1', name: 'Zinc', addedBy: { id: 'u', name: 'Sam', role: 'caregiver' }, ...base };
  const a2: Medicine = { id: 'a2', patientId: 'p-1', name: 'Aspirin', addedBy: null, ...base, stoppedAt: '2026-10-20T12:00:00.000Z' };
  const b1: Medicine = { id: 'b1', patientId: 'p-2', name: 'Iron', addedBy: null, ...base };
  const c1: Medicine = { id: 'c1', patientId: 'p-9', name: 'Calcium', addedBy: null, ...base };

  it('names the person and their role, or says nothing when unknown', () => {
    assert.equal(addedByText(a1), 'Added by Sam (caregiver)');
    assert.equal(addedByText(a2), null);
    assert.equal(addedByText({ addedBy: { id: 'u', name: 'Sue', role: '' } }), 'Added by Sue');
  });

  it('groups by patient name, active medicines first, and names a patient it does not know', () => {
    const people = [{ id: 'p-2', name: 'Bob' }, { id: 'p-1', name: 'Ana' }];
    const groups = groupByPatient([a2, b1, c1, a1], people, '2026-10-29');
    assert.deepEqual(groups.map((g) => g.name), ['Ana', 'Bob', 'Patient']);
    assert.deepEqual(groups[0].medicines.map((m) => m.name), ['Zinc', 'Aspirin']);
    assert.deepEqual(groupByPatient([], people, '2026-10-29'), []);
  });
});

describe('the medicines permission', () => {
  it('is checked by its backend code only', () => {
    assert.equal(MEDICINES_MANAGE, 'medicines.manage');
    assert.equal(hasPermission(['tasks.view', 'medicines.manage'], MEDICINES_MANAGE), true);
    assert.equal(hasPermission(['tasks.view'], MEDICINES_MANAGE), false);
    assert.equal(hasPermission(undefined, MEDICINES_MANAGE), false);
  });
});
