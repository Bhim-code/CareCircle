import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mergeReloaded, reminderStatus, SERVER_STATUS_FRESH_MINUTES } from '../src/application/reminders';
import { fromServerStatus } from '../src/application/serverStatus';
import type { Reminder } from '../src/domain/entities/Reminder';
import { ApiClient } from '../src/infrastructure/http/ApiClient';
import { toPatientDose } from '../src/infrastructure/http/HttpCaregiverDoseService';
import { HttpReminderService } from '../src/infrastructure/http/HttpReminderService';
import { TokenStore } from '../src/infrastructure/http/TokenStore';
import { MemorySessionStorage } from '../src/infrastructure/storage/MemorySessionStorage';

const AT = '2026-11-14T12:00:00.000Z';
const minutes = (n: number) => new Date(Date.parse(AT) + n * 60_000);

function dose(extra: Partial<Reminder> = {}): Reminder {
  return { id: 'r-1', medicineName: 'Metformin', scheduledAt: AT, acknowledged: false, ...extra };
}

describe('fromServerStatus', () => {
  it('turns the server words into the app words', () => {
    assert.equal(fromServerStatus('taken'), 'acknowledged');
    for (const word of ['upcoming', 'due', 'skipped', 'missed'] as const) assert.equal(fromServerStatus(word), word);
  });

  it('ignores anything it does not know', () => {
    assert.equal(fromServerStatus('late'), undefined);
    assert.equal(fromServerStatus(undefined), undefined);
  });
});

describe('reminderStatus with the server status', () => {
  it('shows "due" for a dose 20 minutes late when the server says due (the phone alone would say missed)', () => {
    const now = minutes(20);
    assert.equal(reminderStatus(dose(), now), 'missed');
    assert.equal(reminderStatus(dose({ serverStatus: 'due', serverStatusAt: minutes(19).toISOString() }), now), 'due');
  });

  it('shows "missed" as soon as the server says so, whatever the phone rule is', () => {
    const now = minutes(4);
    assert.equal(reminderStatus(dose({ serverStatus: 'missed', serverStatusAt: now.toISOString() }), now), 'missed');
  });

  it('turns "upcoming" into "due" once the dose time has come, without waiting for a reload', () => {
    const status = reminderStatus(dose({ serverStatus: 'upcoming', serverStatusAt: minutes(-5).toISOString() }), minutes(1));
    assert.equal(status, 'due');
  });

  it('puts what the person did on this phone first', () => {
    const fresh = { serverStatus: 'due' as const, serverStatusAt: AT };
    assert.equal(reminderStatus(dose({ ...fresh, acknowledged: true }), minutes(1)), 'acknowledged');
    assert.equal(reminderStatus(dose({ ...fresh, skipped: true }), minutes(1)), 'skipped');
  });

  it('falls back to the phone rule when the server status is old (offline) or missing (demo)', () => {
    const now = minutes(SERVER_STATUS_FRESH_MINUTES + 30);
    const old = dose({ serverStatus: 'due', serverStatusAt: AT });
    assert.equal(reminderStatus(old, now), 'missed');
    assert.equal(reminderStatus(dose(), minutes(-1)), 'upcoming');
  });
});

describe('mergeReloaded', () => {
  it('keeps an answer given on this phone while a reload was on its way', () => {
    const current = [dose({ acknowledged: true }), dose({ id: 'r-2', skipped: true })];
    const loaded = [dose({ serverStatus: 'due', serverStatusAt: AT }), dose({ id: 'r-2', serverStatus: 'missed', serverStatusAt: AT })];
    const merged = mergeReloaded(current, loaded);
    assert.equal(merged[0].acknowledged, true);
    assert.equal(merged[1].skipped, true);
    assert.equal(merged[0].serverStatus, 'due');
  });

  it('takes the reload as it is otherwise, including doses that are new or gone', () => {
    const loaded = [dose({ id: 'r-3', serverStatus: 'upcoming', serverStatusAt: AT })];
    assert.deepEqual(mergeReloaded([dose()], loaded), loaded);
  });
});

describe('services keep the server status and when it was given', () => {
  it('HttpReminderService maps status and stamps the time of the answer', async () => {
    const tokens = new TokenStore(new MemorySessionStorage());
    await tokens.set({ accessToken: 'a', refreshToken: 'r' });
    const api = new ApiClient({
      baseUrl: 'https://api.test',
      tokens,
      fetch: (async () =>
        new Response(JSON.stringify([{ id: 'r-1', medicineName: 'Metformin', scheduledAt: AT, acknowledged: true, status: 'taken' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as unknown as typeof fetch,
    });
    const [one] = await new HttpReminderService(api, () => 'UTC', () => minutes(25)).listForDay('u-1', '2026-11-14');
    assert.equal(one.serverStatus, 'acknowledged');
    assert.equal(one.serverStatusAt, minutes(25).toISOString());
  });

  it('a caregiver dose keeps the server status too', () => {
    const row = { id: 'r-1', medicineName: 'Metformin', scheduledAt: AT, patientId: 'p-1', patientName: 'Ana', status: 'missed' };
    const mapped = toPatientDose(row, AT);
    assert.equal(mapped.serverStatus, 'missed');
    assert.equal(reminderStatus(mapped, minutes(10)), 'missed');
  });
});
